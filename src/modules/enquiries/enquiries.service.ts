import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { RequestContext } from '../../common/decorators/index.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  CreateEnquiryDto,
  EnquiryQueryDto,
  UpdateEnquiryDto,
} from './dto/enquiry.dto.js';

@Injectable()
export class EnquiriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: CreateEnquiryDto, ctx: RequestContext) {
    const e = await this.prisma.enquiry.create({ data: dto });
    await this.audit.log(ctx, {
      action: 'enquiry.created',
      entityType: 'Enquiry',
      entityId: e.id,
      actorLabel: 'customer',
    });
    await this.notifications.sendEnquiryReceived(e);
    return {
      id: e.id,
      message:
        'Thank you — we have received your enquiry and will contact you shortly.',
    };
  }

  async list(q: EnquiryQueryDto) {
    const where: Prisma.EnquiryWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { message: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { phone: { contains: q.search.replace(/\s/g, '') } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.enquiry.findMany({
        where,
        include: {
          category: { select: { name: true, slug: true } },
          assignedTo: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: orderBy(q, ['createdAt', 'status'], 'createdAt'),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.enquiry.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async get(id: string) {
    const e = await this.prisma.enquiry.findUnique({
      where: { id },
      include: {
        category: true,
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    if (!e) throw new NotFoundException('Enquiry not found');
    return e;
  }

  async update(id: string, dto: UpdateEnquiryDto, ctx: RequestContext) {
    await this.get(id);
    const e = await this.prisma.enquiry.update({ where: { id }, data: dto });
    await this.audit.log(ctx, {
      action: 'enquiry.updated',
      entityType: 'Enquiry',
      entityId: id,
      metadata: { changes: dto },
    });
    return e;
  }
}
