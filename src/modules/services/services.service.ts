import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DepositType,
  PricingModel,
  ServiceKind,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { slugify } from '../../common/utils/text.js';
import { percentageOf } from '../../common/utils/money.js';
import type { RequestContext } from '../../common/decorators/index.js';
import {
  BOOKING_FIELD_PRESETS,
  assertValidFieldDefinitions,
} from './booking-fields.js';
import type {
  CreateServiceDto,
  ServiceQueryDto,
  UpdateServiceDto,
} from './dto/service.dto.js';

/** Fields safe to show the public website. */
const publicInclude = {
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ServiceInclude;

/** Deposit the service's own rule asks for, given a quoted total (kobo). null = no deposit rule. */
export function depositForQuote(
  service: { depositType: DepositType; depositValue: number | null },
  quotedKobo: number,
): number | null {
  if (service.depositType === DepositType.NONE || !service.depositValue)
    return null;
  const raw =
    service.depositType === DepositType.FIXED_AMOUNT
      ? service.depositValue
      : percentageOf(quotedKobo, service.depositValue);
  return Math.min(Math.max(raw, 1), quotedKobo);
}

@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private where(
    q: ServiceQueryDto,
    activeOnly: boolean,
  ): Prisma.ServiceWhereInput {
    return {
      ...(activeOnly
        ? { isActive: true, category: { isActive: true } }
        : q.isActive !== undefined
          ? { isActive: q.isActive === 'true' }
          : {}),
      ...(q.category ? { category: { slug: q.category } } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.pricingModel ? { pricingModel: q.pricingModel } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { description: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  async list(q: ServiceQueryDto, activeOnly: boolean) {
    const where = this.where(q, activeOnly);
    const [rows, total] = await Promise.all([
      this.prisma.service.findMany({
        where,
        include: publicInclude,
        orderBy: q.sortBy
          ? orderBy(q, ['name', 'createdAt', 'sortOrder'], 'sortOrder')
          : [{ sortOrder: 'asc' }, { name: 'asc' }],
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.service.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async getBySlug(slug: string) {
    const s = await this.prisma.service.findFirst({
      where: { slug, isActive: true, category: { isActive: true } },
      include: publicInclude,
    });
    if (!s || String(s.kind) === 'PRODUCT_ORDER')
      throw new NotFoundException('Service not found');
    return s;
  }

  async getById(id: string) {
    const s = await this.prisma.service.findUnique({
      where: { id },
      include: publicInclude,
    });
    if (!s) throw new NotFoundException('Service not found');
    return s;
  }

  private validatePricing(d: {
    pricingModel?: PricingModel;
    basePriceKobo?: number | null;
    depositType?: DepositType;
    depositValue?: number | null;
  }) {
    if (d.pricingModel === PricingModel.FIXED && !d.basePriceKobo)
      throw new BadRequestException('FIXED pricing requires basePriceKobo');
    if (d.depositType && d.depositType !== DepositType.NONE) {
      if (!d.depositValue)
        throw new BadRequestException(
          'depositValue is required when a deposit type is set',
        );
      if (d.depositType === DepositType.PERCENTAGE && d.depositValue > 10000)
        throw new BadRequestException(
          'A percentage deposit is in basis points and cannot exceed 10000 (100%)',
        );
    }
  }

  private async uniqueSlug(base: string): Promise<string> {
    let slug = base || 'service';
    for (
      let i = 2;
      await this.prisma.service.findUnique({ where: { slug } });
      i++
    )
      slug = `${base}-${i}`;
    return slug;
  }

  async create(dto: CreateServiceDto, ctx: RequestContext) {
    this.validatePricing(dto);
    const category = await this.prisma.serviceCategory.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) throw new BadRequestException('Unknown categoryId');
    const kind = dto.kind ?? ServiceKind.GENERAL;
    const fields = dto.bookingFields ?? BOOKING_FIELD_PRESETS[kind];
    assertValidFieldDefinitions(fields);
    if (
      dto.slug &&
      (await this.prisma.service.findUnique({ where: { slug: dto.slug } }))
    )
      throw new ConflictException('A service with this slug already exists');
    const { bookingFields: _ignored, slug, ...rest } = dto;
    const svc = await this.prisma.service.create({
      data: {
        ...rest,
        kind,
        slug: slug ?? (await this.uniqueSlug(slugify(dto.name))),
        requiresScheduling: dto.requiresScheduling ?? true,
        bookingFields: fields as unknown as Prisma.InputJsonValue,
      },
      include: publicInclude,
    });
    await this.audit.log(ctx, {
      action: 'service.created',
      entityType: 'Service',
      entityId: svc.id,
      metadata: { name: svc.name },
    });
    return svc;
  }

  async update(id: string, dto: UpdateServiceDto, ctx: RequestContext) {
    const existing = await this.prisma.service.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Service not found');
    this.validatePricing({
      pricingModel: dto.pricingModel ?? existing.pricingModel,
      basePriceKobo:
        dto.basePriceKobo === undefined
          ? existing.basePriceKobo
          : dto.basePriceKobo,
      depositType: dto.depositType ?? existing.depositType,
      depositValue:
        dto.depositValue === undefined
          ? existing.depositValue
          : dto.depositValue,
    });
    if (dto.bookingFields) assertValidFieldDefinitions(dto.bookingFields);
    if (
      dto.slug &&
      dto.slug !== existing.slug &&
      (await this.prisma.service.findUnique({ where: { slug: dto.slug } }))
    )
      throw new ConflictException('A service with this slug already exists');
    const { bookingFields, ...rest } = dto;
    const svc = await this.prisma.service.update({
      where: { id },
      data: {
        ...rest,
        ...(bookingFields
          ? { bookingFields: bookingFields as unknown as Prisma.InputJsonValue }
          : {}),
      },
      include: publicInclude,
    });
    await this.audit.log(ctx, {
      action: 'service.updated',
      entityType: 'Service',
      entityId: id,
      metadata: { changes: dto },
    });
    return svc;
  }

  async remove(id: string, ctx: RequestContext) {
    const bookings = await this.prisma.booking.count({
      where: { serviceId: id },
    });
    if (bookings > 0)
      throw new ConflictException(
        'This service has bookings. Deactivate it instead of deleting it.',
      );
    await this.prisma.service.delete({ where: { id } });
    await this.audit.log(ctx, {
      action: 'service.deleted',
      entityType: 'Service',
      entityId: id,
    });
    return { success: true };
  }
}
