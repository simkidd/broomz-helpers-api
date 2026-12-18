import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ProductOrderStatus,
  Prisma,
  RoleName,
  type ProductOrder,
} from '../../generated/prisma/client.js';
import type { RequestContext } from '../../common/decorators/index.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { normalizePhone } from '../../common/utils/text.js';
import { randomCode } from '../../common/utils/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  CreateProductOrderDto,
  LookupProductOrderDto,
  ProductOrderQueryDto,
  UpdateProductOrderDto,
} from './dto/product-order.dto.js';

const include = {
  items: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.ProductOrderInclude;

type IncludedProductOrder = Prisma.ProductOrderGetPayload<{
  include: typeof include;
}>;

@Injectable()
export class ProductOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async newReference(): Promise<string> {
    const now = new Date();
    const date = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    for (let attempt = 0; attempt < 8; attempt++) {
      const reference = `BHO-${date}-${randomCode(5)}`;
      if (
        !(await this.prisma.productOrder.findUnique({ where: { reference } }))
      )
        return reference;
    }
    throw new Error('Could not generate a unique product-order reference');
  }

  private contactMatches(order: ProductOrder, contact: string): boolean {
    const value = contact.trim().toLowerCase();
    return (
      value === order.contactEmail?.toLowerCase() ||
      normalizePhone(contact) === order.contactPhone
    );
  }

  private async findOrder(reference: string) {
    const order = await this.prisma.productOrder.findUnique({
      where: { reference: reference.trim().toUpperCase() },
      include,
    });
    if (!order) throw new NotFoundException('Product order not found');
    return order;
  }

  private publicView(order: IncludedProductOrder) {
    return {
      id: order.id,
      reference: order.reference,
      status: order.status,
      contactName: order.contactName,
      customerNotes: order.customerNotes,
      deliveryAddress: order.deliveryAddress,
      deliveryCity: order.deliveryCity,
      deliveryState: order.deliveryState,
      deliveryNotes: order.deliveryNotes,
      quotedAmountKobo: order.quotedAmountKobo,
      items: order.items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unitPriceKobo: item.unitPriceKobo,
        totalKobo: item.totalKobo,
      })),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  async create(dto: CreateProductOrderDto, ctx: RequestContext) {
    const productIds = dto.items.map((item) => item.productId);
    if (new Set(productIds).size !== productIds.length)
      throw new BadRequestException('Each product can only be listed once');

    const reference = await this.newReference();
    const order = await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: {
          id: { in: productIds },
          isActive: true,
        },
      });
      const productById = new Map(
        products.map((product) => [product.id, product]),
      );
      const lines = dto.items.map((line) => {
        const product = productById.get(line.productId);
        if (!product)
          throw new BadRequestException('A selected product is unavailable');
        if (!product.inStock)
          throw new BadRequestException(`${product.name} is out of stock`);
        if (line.quantity < product.minOrderQuantity)
          throw new BadRequestException(
            `${product.name} requires a minimum order of ${product.minOrderQuantity}`,
          );
        return {
          productId: product.id,
          description: product.name,
          quantity: line.quantity,
          unitPriceKobo: product.priceKobo,
          totalKobo:
            product.priceKobo === null
              ? null
              : product.priceKobo * line.quantity,
        };
      });

      let customer =
        ctx.user?.role === RoleName.CUSTOMER
          ? await tx.customer.findUnique({ where: { userId: ctx.user.id } })
          : null;
      if (!customer)
        customer = await tx.customer.findFirst({
          where: {
            userId: null,
            OR: [
              { phone: dto.contactPhone },
              ...(dto.contactEmail ? [{ email: dto.contactEmail }] : []),
            ],
          },
        });
      if (!customer) {
        customer = await tx.customer.create({
          data: {
            fullName: dto.contactName,
            email: dto.contactEmail,
            phone: dto.contactPhone,
          },
        });
      } else if (dto.contactEmail && !customer.email) {
        customer = await tx.customer.update({
          where: { id: customer.id },
          data: { email: dto.contactEmail },
        });
      }

      return tx.productOrder.create({
        data: {
          reference,
          customerId: customer.id,
          contactName: dto.contactName,
          contactEmail: dto.contactEmail,
          contactPhone: dto.contactPhone,
          deliveryAddress: dto.deliveryAddress,
          deliveryCity: dto.deliveryCity,
          deliveryState: dto.deliveryState,
          deliveryNotes: dto.deliveryNotes,
          customerNotes: dto.customerNotes,
          items: { create: lines },
        },
        include,
      });
    });

    await this.audit.log(ctx, {
      action: 'product-order.created',
      entityType: 'ProductOrder',
      entityId: order.id,
      actorLabel: 'customer',
      metadata: { reference, itemCount: order.items.length },
    });
    await this.notifications.notifyProductOrderReceived({
      id: order.id,
      reference: order.reference,
      customerId: order.customerId,
      contactName: order.contactName,
      contactEmail: order.contactEmail,
    });
    return this.publicView(order);
  }

  async lookup(dto: LookupProductOrderDto) {
    const order = await this.findOrder(dto.reference);
    if (!this.contactMatches(order, dto.contact))
      throw new NotFoundException(
        'No product order found for that reference and contact',
      );
    return this.publicView(order);
  }

  async myList(userId: string, q: ProductOrderQueryDto) {
    const customer = await this.prisma.customer.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!customer) return paginated([], 0, q.page, q.limit);

    const where: Prisma.ProductOrderWhereInput = {
      customerId: customer.id,
      ...(q.status ? { status: q.status } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.productOrder.findMany({
        where,
        include,
        orderBy: orderBy(q, ['createdAt', 'status', 'reference'], 'createdAt'),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.productOrder.count({ where }),
    ]);
    return paginated(
      rows.map((row) => this.publicView(row)),
      total,
      q.page,
      q.limit,
    );
  }

  async myGet(userId: string, reference: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { userId },
      select: { id: true },
    });
    const order = customer
      ? await this.prisma.productOrder.findFirst({
          where: {
            customerId: customer.id,
            reference: reference.trim().toUpperCase(),
          },
          include,
        })
      : null;
    if (!order) throw new NotFoundException('Product order not found');
    return this.publicView(order);
  }

  async list(q: ProductOrderQueryDto) {
    const where: Prisma.ProductOrderWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search, mode: 'insensitive' } },
              { contactName: { contains: q.search, mode: 'insensitive' } },
              { contactPhone: { contains: q.search.replace(/\s/g, '') } },
              { contactEmail: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.productOrder.findMany({
        where,
        include,
        orderBy: orderBy(q, ['createdAt', 'status', 'reference'], 'createdAt'),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.productOrder.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async get(id: string) {
    return this.findOrderById(id);
  }

  private async findOrderById(id: string) {
    const order = await this.prisma.productOrder.findUnique({
      where: { id },
      include,
    });
    if (!order) throw new NotFoundException('Product order not found');
    return order;
  }

  async update(id: string, dto: UpdateProductOrderDto, ctx: RequestContext) {
    const existing = await this.findOrderById(id);
    if (
      dto.status === ProductOrderStatus.AWAITING_CUSTOMER &&
      (dto.quotedAmountKobo ?? existing.quotedAmountKobo) === null
    ) {
      throw new BadRequestException(
        'Set the final quoted amount before requesting customer confirmation',
      );
    }
    const order = await this.prisma.productOrder.update({
      where: { id },
      data: dto,
      include,
    });
    await this.audit.log(ctx, {
      action: 'product-order.updated',
      entityType: 'ProductOrder',
      entityId: order.id,
      metadata: { changes: dto },
    });
    if (
      order.status === ProductOrderStatus.AWAITING_CUSTOMER &&
      (existing.status !== order.status ||
        existing.quotedAmountKobo !== order.quotedAmountKobo) &&
      order.quotedAmountKobo !== null
    ) {
      await this.notifications.notifyProductOrderQuoted({
        id: order.id,
        reference: order.reference,
        customerId: order.customerId,
        contactName: order.contactName,
        contactEmail: order.contactEmail,
        quotedAmountKobo: order.quotedAmountKobo,
      });
    }
    return order;
  }
}
