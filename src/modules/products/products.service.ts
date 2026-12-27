import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { slugify } from '../../common/utils/text.js';
import type { RequestContext } from '../../common/decorators/index.js';
import { UploadsService } from '../uploads/uploads.service.js';
import type {
  AddProductImageDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto.js';

const include = {
  images: { orderBy: { sortOrder: 'asc' } },
  variants: { orderBy: { sortOrder: 'asc' } },
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly uploads: UploadsService,
  ) {}

  async list(q: ProductQueryDto, activeOnly: boolean) {
    const where: Prisma.ProductWhereInput = {
      ...(activeOnly
        ? { isActive: true }
        : q.isActive !== undefined
          ? { isActive: q.isActive === 'true' }
          : {}),
      ...(q.inStock === 'true'
        ? {
            OR: [
              { madeToOrder: true },
              { stockQuantity: { gt: 0 } },
              { variants: { some: { stockQuantity: { gt: 0 } } } },
            ],
          }
        : q.inStock === 'false'
          ? {
              madeToOrder: false,
              stockQuantity: { equals: 0 },
              variants: { none: { stockQuantity: { gt: 0 } } },
            }
          : {}),
      ...(q.category ? { category: { slug: q.category } } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { description: { contains: q.search, mode: 'insensitive' } },
              { sku: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include,
        orderBy: q.sortBy
          ? orderBy(
              q,
              ['name', 'priceKobo', 'createdAt', 'sortOrder'],
              'sortOrder',
            )
          : [{ sortOrder: 'asc' }, { name: 'asc' }],
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.product.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async getBySlug(slug: string) {
    const p = await this.prisma.product.findFirst({
      where: { slug, isActive: true },
      include,
    });
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  async getById(id: string) {
    const p = await this.prisma.product.findUnique({ where: { id }, include });
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  private async uniqueSlug(base: string) {
    let slug = base || 'product';
    for (
      let i = 2;
      await this.prisma.product.findUnique({ where: { slug } });
      i++
    )
      slug = `${base}-${i}`;
    return slug;
  }

  async create(dto: CreateProductDto, ctx: RequestContext) {
    if (
      dto.slug &&
      (await this.prisma.product.findUnique({ where: { slug: dto.slug } }))
    )
      throw new ConflictException('A product with this slug already exists');
    const { variants, ...rest } = dto;
    const p = await this.prisma.product.create({
      data: {
        ...rest,
        slug: dto.slug ?? (await this.uniqueSlug(slugify(dto.name))),
        ...(variants && variants.length > 0
          ? {
              variants: {
                create: variants.map((v, i) => ({
                  label: v.label,
                  priceKobo: v.priceKobo ?? null,
                  stockQuantity: v.stockQuantity ?? 0,
                  sortOrder: i,
                })),
              },
            }
          : {}),
      },
      include,
    });
    await this.audit.log(ctx, {
      action: 'product.created',
      entityType: 'Product',
      entityId: p.id,
      metadata: { name: p.name },
    });
    return p;
  }

  async update(id: string, dto: UpdateProductDto, ctx: RequestContext) {
    await this.getById(id);
    const { variants, ...rest } = dto;
    const p = await this.prisma.$transaction(async (tx) => {
      if (variants !== undefined) {
        const keepIds = variants.map((v) => v.id).filter((x): x is string => Boolean(x));
        await tx.productVariant.deleteMany({
          where: {
            productId: id,
            ...(keepIds.length > 0 ? { id: { notIn: keepIds } } : {}),
          },
        });
        for (let i = 0; i < variants.length; i++) {
          const v = variants[i];
          if (v.id) {
            await tx.productVariant.updateMany({
              where: { id: v.id, productId: id },
              data: {
                label: v.label,
                priceKobo: v.priceKobo ?? null,
                stockQuantity: v.stockQuantity ?? 0,
                sortOrder: i,
              },
            });
          } else {
            await tx.productVariant.create({
              data: {
                productId: id,
                label: v.label,
                priceKobo: v.priceKobo ?? null,
                stockQuantity: v.stockQuantity ?? 0,
                sortOrder: i,
              },
            });
          }
        }
      }
      return tx.product.update({
        where: { id },
        data: rest,
        include,
      });
    });
    await this.audit.log(ctx, {
      action: 'product.updated',
      entityType: 'Product',
      entityId: id,
      metadata: { changes: dto },
    });
    return p;
  }

  async remove(id: string, ctx: RequestContext) {
    const product = await this.getById(id);
    const [usedByBooking, usedByProductOrder] = await Promise.all([
      this.prisma.bookingItem.count({ where: { productId: id } }),
      this.prisma.productOrderItem.count({ where: { productId: id } }),
    ]);
    const used = usedByBooking + usedByProductOrder;
    if (used > 0)
      throw new ConflictException(
        'This product appears in orders. Deactivate it instead of deleting it.',
      );

    const imageUrls = [...new Set(product.images.map((image) => image.url))];
    if (imageUrls.length > 0) {
      const [otherProductImages, serviceImages, categoryImages] =
        await Promise.all([
          this.prisma.productImage.findMany({
            where: { url: { in: imageUrls }, productId: { not: id } },
            select: { url: true },
          }),
          this.prisma.service.findMany({
            where: { imageUrl: { in: imageUrls } },
            select: { imageUrl: true },
          }),
          this.prisma.serviceCategory.findMany({
            where: { imageUrl: { in: imageUrls } },
            select: { imageUrl: true },
          }),
        ]);
      const sharedUrls = new Set([
        ...otherProductImages.map((image) => image.url),
        ...serviceImages.flatMap((service) =>
          service.imageUrl ? [service.imageUrl] : [],
        ),
        ...categoryImages.flatMap((category) =>
          category.imageUrl ? [category.imageUrl] : [],
        ),
      ]);
      await this.uploads.deleteStoredImages(
        imageUrls.filter((url) => !sharedUrls.has(url)),
      );
    }

    await this.prisma.product.delete({ where: { id } });
    await this.audit.log(ctx, {
      action: 'product.deleted',
      entityType: 'Product',
      entityId: id,
    });
    return { success: true };
  }

  async addImage(id: string, dto: AddProductImageDto, ctx: RequestContext) {
    await this.getById(id);
    const count = await this.prisma.productImage.count({
      where: { productId: id },
    });
    const img = await this.prisma.productImage.create({
      data: {
        productId: id,
        url: dto.url,
        altText: dto.altText,
        sortOrder: dto.sortOrder ?? count,
      },
    });
    await this.audit.log(ctx, {
      action: 'product.image_added',
      entityType: 'Product',
      entityId: id,
    });
    return img;
  }

  async removeImage(id: string, imageId: string, ctx: RequestContext) {
    const res = await this.prisma.productImage.deleteMany({
      where: { id: imageId, productId: id },
    });
    if (res.count === 0) throw new NotFoundException('Image not found');
    await this.audit.log(ctx, {
      action: 'product.image_removed',
      entityType: 'Product',
      entityId: id,
      metadata: { imageId },
    });
    return { success: true };
  }
}
