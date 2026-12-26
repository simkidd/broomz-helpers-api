import { Injectable, NotFoundException } from '@nestjs/common';
import type { RequestContext } from '../../common/decorators/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import type {
  CreatePortfolioItemDto,
  UpdatePortfolioItemDto,
} from './dto/portfolio.dto.js';

const include = {
  category: { select: { id: true, name: true, slug: true } },
};

@Injectable()
export class PortfolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listPublic(categorySlug?: string) {
    return this.prisma.portfolioItem.findMany({
      where: {
        isPublished: true,
        ...(categorySlug ? { category: { slug: categorySlug } } : {}),
      },
      include,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  listAdmin() {
    return this.prisma.portfolioItem.findMany({
      include,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async create(dto: CreatePortfolioItemDto, ctx: RequestContext) {
    const item = await this.prisma.portfolioItem.create({
      data: {
        ...dto,
        completedAt: dto.completedAt ? new Date(dto.completedAt) : null,
      },
      include,
    });
    await this.audit.log(ctx, {
      action: 'portfolio.created',
      entityType: 'PortfolioItem',
      entityId: item.id,
      metadata: { title: item.title },
    });
    return item;
  }

  async update(id: string, dto: UpdatePortfolioItemDto, ctx: RequestContext) {
    const existing = await this.prisma.portfolioItem.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Job showcase item not found');
    const item = await this.prisma.portfolioItem.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.completedAt !== undefined
          ? { completedAt: dto.completedAt ? new Date(dto.completedAt) : null }
          : {}),
      },
      include,
    });
    await this.audit.log(ctx, {
      action: 'portfolio.updated',
      entityType: 'PortfolioItem',
      entityId: id,
    });
    return item;
  }

  async remove(id: string, ctx: RequestContext) {
    const existing = await this.prisma.portfolioItem.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Job showcase item not found');
    await this.prisma.portfolioItem.delete({ where: { id } });
    await this.audit.log(ctx, {
      action: 'portfolio.deleted',
      entityType: 'PortfolioItem',
      entityId: id,
    });
    return { deleted: true };
  }
}
