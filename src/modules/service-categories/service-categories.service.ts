import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { slugify } from '../../common/utils/text.js';
import type { RequestContext } from '../../common/decorators/index.js';
import type {
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/category.dto.js';

@Injectable()
export class ServiceCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listPublic() {
    return this.prisma.serviceCategory.findMany({
      where: {
        isActive: true,
        services: { some: { isActive: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { services: { where: { isActive: true } } } },
      },
    });
  }

  listAdmin() {
    return this.prisma.serviceCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { services: true, products: true } } },
    });
  }

  async getBySlug(slug: string) {
    const c = await this.prisma.serviceCategory.findFirst({
      where: { slug, isActive: true },
    });
    if (!c) throw new NotFoundException('Category not found');
    return c;
  }

  async create(dto: CreateCategoryDto, ctx: RequestContext) {
    const slug = dto.slug ?? slugify(dto.name);
    const c = await this.prisma.serviceCategory.create({
      data: { ...dto, slug },
    });
    await this.audit.log(ctx, {
      action: 'category.created',
      entityType: 'ServiceCategory',
      entityId: c.id,
      metadata: { name: c.name },
    });
    return c;
  }

  async update(id: string, dto: UpdateCategoryDto, ctx: RequestContext) {
    const c = await this.prisma.serviceCategory.update({
      where: { id },
      data: dto,
    });
    await this.audit.log(ctx, {
      action: 'category.updated',
      entityType: 'ServiceCategory',
      entityId: id,
      metadata: { changes: dto },
    });
    return c;
  }

  async remove(id: string, ctx: RequestContext) {
    const [serviceCount, productCount] = await Promise.all([
      this.prisma.service.count({ where: { categoryId: id } }),
      this.prisma.product.count({ where: { categoryId: id } }),
    ]);
    if (serviceCount > 0 || productCount > 0)
      throw new ConflictException(
        'Category still has services or products. Deactivate it instead, or move/delete its contents first.',
      );
    await this.prisma.serviceCategory.delete({ where: { id } });
    await this.audit.log(ctx, {
      action: 'category.deleted',
      entityType: 'ServiceCategory',
      entityId: id,
    });
    return { success: true };
  }
}
