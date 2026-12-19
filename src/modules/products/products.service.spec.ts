import { ConflictException } from '@nestjs/common';
import type { RequestContext } from '../../common/decorators/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  const imageUrl =
    'https://storage.example.neon.tech/assets/uploads/products/550e8400-e29b-41d4-a716-446655440000.jpg';

  function setup({
    otherProductImages = [],
    usedByBooking = 0,
    usedByProductOrder = 0,
  }: {
    otherProductImages?: { url: string }[];
    usedByBooking?: number;
    usedByProductOrder?: number;
  } = {}) {
    const prisma = {
      product: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'product-id',
          images: [{ url: imageUrl }],
        }),
        delete: vi.fn().mockResolvedValue({}),
      },
      bookingItem: { count: vi.fn().mockResolvedValue(usedByBooking) },
      productOrderItem: {
        count: vi.fn().mockResolvedValue(usedByProductOrder),
      },
      productImage: {
        findMany: vi.fn().mockResolvedValue(otherProductImages),
      },
      service: { findMany: vi.fn().mockResolvedValue([]) },
      serviceCategory: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const uploads = {
      deleteStoredImages: vi.fn().mockResolvedValue(undefined),
    } as unknown as UploadsService;
    const audit = { log: vi.fn() } as unknown as AuditService;

    return {
      service: new ProductsService(prisma, audit, uploads),
      prisma,
      uploads,
    };
  }

  it('deletes unshared stored images before deleting the product', async () => {
    const { service, prisma, uploads } = setup();
    const sequence: string[] = [];
    vi.mocked(uploads.deleteStoredImages).mockImplementation(async () => {
      sequence.push('images');
    });
    vi.mocked(prisma.product.delete).mockImplementation(async () => {
      sequence.push('product');
      return {} as never;
    });

    await service.remove('product-id', {} as RequestContext);

    expect(uploads.deleteStoredImages).toHaveBeenCalledWith([imageUrl]);
    expect(sequence).toEqual(['images', 'product']);
  });

  it('keeps images referenced by another product', async () => {
    const { service, uploads } = setup({
      otherProductImages: [{ url: imageUrl }],
    });

    await service.remove('product-id', {} as RequestContext);

    expect(uploads.deleteStoredImages).toHaveBeenCalledWith([]);
  });

  it('does not delete images when product history prevents deletion', async () => {
    const { service, uploads } = setup({ usedByBooking: 1 });

    await expect(
      service.remove('product-id', {} as RequestContext),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(uploads.deleteStoredImages).not.toHaveBeenCalled();
  });
});
