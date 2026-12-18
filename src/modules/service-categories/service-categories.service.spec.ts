import { ConflictException } from '@nestjs/common';
import type { RequestContext } from '../../common/decorators/index.js';
import { ServiceCategoriesService } from './service-categories.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';

describe('ServiceCategoriesService', () => {
  it('only lists categories that have active services publicly', async () => {
    const prisma = {
      serviceCategory: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new ServiceCategoriesService(prisma, {} as AuditService);

    await service.listPublic();

    expect(prisma.serviceCategory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          services: { some: { isActive: true } },
        },
      }),
    );
  });

  it('prevents deleting a category that still contains products', async () => {
    const prisma = {
      service: { count: vi.fn().mockResolvedValue(0) },
      product: { count: vi.fn().mockResolvedValue(1) },
      serviceCategory: { delete: vi.fn() },
    } as unknown as PrismaService;
    const service = new ServiceCategoriesService(prisma, {} as AuditService);

    await expect(
      service.remove('category-id', {} as RequestContext),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.serviceCategory.delete).not.toHaveBeenCalled();
  });
});
