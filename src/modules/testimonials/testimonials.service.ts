import { Injectable, NotFoundException } from '@nestjs/common';
import type { RequestContext } from '../../common/decorators/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import type {
  CreateTestimonialDto,
  UpdateTestimonialDto,
} from './dto/testimonial.dto.js';

@Injectable()
export class TestimonialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listPublic() {
    return this.prisma.testimonial.findMany({
      where: { isPublished: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  listAdmin() {
    return this.prisma.testimonial.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async create(dto: CreateTestimonialDto, ctx: RequestContext) {
    const item = await this.prisma.testimonial.create({ data: dto });
    await this.audit.log(ctx, {
      action: 'testimonial.created',
      entityType: 'Testimonial',
      entityId: item.id,
      metadata: { customerName: item.customerName },
    });
    return item;
  }

  async update(id: string, dto: UpdateTestimonialDto, ctx: RequestContext) {
    const existing = await this.prisma.testimonial.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Review not found');
    const item = await this.prisma.testimonial.update({
      where: { id },
      data: dto,
    });
    await this.audit.log(ctx, {
      action: 'testimonial.updated',
      entityType: 'Testimonial',
      entityId: id,
    });
    return item;
  }

  async remove(id: string, ctx: RequestContext) {
    const existing = await this.prisma.testimonial.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Review not found');
    await this.prisma.testimonial.delete({ where: { id } });
    await this.audit.log(ctx, {
      action: 'testimonial.deleted',
      entityType: 'Testimonial',
      entityId: id,
    });
    return { deleted: true };
  }
}
