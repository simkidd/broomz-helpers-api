import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PaymentStatus,
  PaymentType,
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
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PaystackService } from '../paystack/paystack.service.js';
import type {
  ConfirmBankTransferDto,
  CreateProductOrderDto,
  LookupProductOrderDto,
  ProductOrderQueryDto,
  UpdateProductOrderDto,
} from './dto/product-order.dto.js';
import { getShippingOption, SHIPPING_OPTIONS } from './shipping.js';

const include = {
  items: { orderBy: { createdAt: 'asc' } },
  payments: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: {
      status: true,
      amountRefundedKobo: true,
      expiresAt: true,
      authorizationUrl: true,
    },
  },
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
    private readonly paystack: PaystackService,
    private readonly config: ConfigService<Env, true>,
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

  private parseDeliveryDate(raw?: string): Date | null {
    if (!raw) return null;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime()))
      throw new BadRequestException('Invalid delivery date');
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    if (date < todayStart)
      throw new BadRequestException('Delivery date cannot be in the past');
    return date;
  }

  getShippingOptions() {
    return SHIPPING_OPTIONS;
  }

  private publicView(order: IncludedProductOrder) {
    const payment = order.payments[0];
    const amountRefundedKobo = order.payments.reduce(
      (sum, p) => sum + p.amountRefundedKobo,
      0,
    );
    return {
      id: order.id,
      reference: order.reference,
      status: order.status,
      contactName: order.contactName,
      customerNotes: order.customerNotes,
      deliveryAddress: order.deliveryAddress,
      deliveryCity: order.deliveryCity,
      deliveryState: order.deliveryState,
      deliveryDate: order.deliveryDate,
      shippingOption: order.shippingOption,
      shippingKobo: order.shippingKobo,
      paymentMethod: order.paymentMethod,
      deliveryNotes: order.deliveryNotes,
      quotedAmountKobo: order.quotedAmountKobo,
      amountRefundedKobo,
      paymentStatus: payment?.status ?? null,
      paymentExpiresAt: payment?.expiresAt ?? null,
      paymentUrl:
        payment?.status === PaymentStatus.PENDING &&
        payment.authorizationUrl &&
        (!payment.expiresAt || payment.expiresAt > new Date())
          ? payment.authorizationUrl
          : null,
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

  private adminView(order: IncludedProductOrder) {
    const { payments, ...orderData } = order;
    return {
      ...orderData,
      amountRefundedKobo: payments.reduce(
        (sum, p) => sum + p.amountRefundedKobo,
        0,
      ),
      paymentStatus: payments[0]?.status ?? null,
      paymentExpiresAt: payments[0]?.expiresAt ?? null,
      paymentUrl: null,
    };
  }

  async create(dto: CreateProductOrderDto, ctx: RequestContext) {
    const productIds = [...new Set(dto.items.map((item) => item.productId))];
    const itemKeys = dto.items.map(
      (item) => `${item.productId}:${item.variantId ?? ''}`,
    );
    if (new Set(itemKeys).size !== itemKeys.length)
      throw new BadRequestException(
        'Each product option can only be listed once',
      );
    const deliveryDate = this.parseDeliveryDate(dto.deliveryDate);
    const shipping = getShippingOption(dto.shippingOption);

    const reference = await this.newReference();
    const order = await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: {
          id: { in: productIds },
          isActive: true,
        },
        include: { variants: true },
      });
      const productById = new Map(
        products.map((product) => [product.id, product]),
      );
      const lines = dto.items.map((line) => {
        const product = productById.get(line.productId);
        if (!product)
          throw new BadRequestException('A selected product is unavailable');
        const variant = line.variantId
          ? product.variants.find((v) => v.id === line.variantId)
          : undefined;
        if (line.variantId && !variant)
          throw new BadRequestException('Selected product option is unavailable');
        if (!line.variantId && product.variants.length > 0)
          throw new BadRequestException(
            `Please select a size/option for ${product.name}`,
          );
        const stock = variant ? variant.stockQuantity : product.stockQuantity;
        const unitPrice = variant ? variant.priceKobo : product.priceKobo;
        const label = variant
          ? `${product.name} (${variant.label})`
          : product.name;
        if (!product.madeToOrder && stock < line.quantity)
          throw new BadRequestException(`${label} is out of stock`);
        if (line.quantity < product.minOrderQuantity)
          throw new BadRequestException(
            `${label} requires a minimum order of ${product.minOrderQuantity}`,
          );
        return {
          productId: product.id,
          variantId: variant?.id ?? null,
          description: label,
          quantity: line.quantity,
          unitPriceKobo: unitPrice,
          totalKobo: unitPrice === null ? null : unitPrice * line.quantity,
        };
      });

      const customer = await this.findOrCreateCustomer(tx, dto, ctx);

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
          deliveryDate,
          shippingOption: shipping?.id ?? null,
          shippingKobo: shipping?.priceKobo ?? 0,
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

  async checkout(dto: CreateProductOrderDto, ctx: RequestContext) {
    const paymentMethod = dto.paymentMethod ?? 'PAYSTACK';
    const contactEmail = dto.contactEmail;
    if (paymentMethod === 'PAYSTACK' && !contactEmail)
      throw new BadRequestException('An email address is required for Paystack payment');

    const productIds = [...new Set(dto.items.map((item) => item.productId))];
    const itemKeys = dto.items.map(
      (item) => `${item.productId}:${item.variantId ?? ''}`,
    );
    if (new Set(itemKeys).size !== itemKeys.length)
      throw new BadRequestException(
        'Each product option can only be listed once',
      );
    const deliveryDate = this.parseDeliveryDate(dto.deliveryDate);
    const shipping =
      getShippingOption(dto.shippingOption ?? 'STANDARD') ??
      SHIPPING_OPTIONS[0];

    const reference = await this.newReference();
    const paymentReference = `BHP-${Date.now().toString(36).toUpperCase()}-${randomCode(6)}`;
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const created = await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, isActive: true },
        include: { variants: true },
      });
      const productById = new Map(
        products.map((product) => [product.id, product]),
      );
      const lines = dto.items.map((line) => {
        const product = productById.get(line.productId);
        if (!product)
          throw new BadRequestException('A selected product is unavailable');
        const variant = line.variantId
          ? product.variants.find((v) => v.id === line.variantId)
          : undefined;
        if (line.variantId && !variant)
          throw new BadRequestException('Selected product option is unavailable');
        if (!line.variantId && product.variants.length > 0)
          throw new BadRequestException(
            `Please select a size/option for ${product.name}`,
          );
        const unitPrice = variant ? variant.priceKobo : product.priceKobo;
        const stock = variant ? variant.stockQuantity : product.stockQuantity;
        const label = variant
          ? `${product.name} (${variant.label})`
          : product.name;
        if (unitPrice === null)
          throw new BadRequestException(
            `${label} needs a quote and cannot be paid online`,
          );
        if (line.quantity < product.minOrderQuantity)
          throw new BadRequestException(
            `${label} requires a minimum order of ${product.minOrderQuantity}`,
          );
        if (!product.madeToOrder && stock < line.quantity)
          throw new ConflictException(
            `${label} has only ${stock} available`,
          );
        return {
          productId: product.id,
          variantId: variant?.id ?? null,
          madeToOrder: product.madeToOrder,
          description: label,
          quantity: line.quantity,
          unitPriceKobo: unitPrice,
          totalKobo: unitPrice * line.quantity,
        };
      });

      for (const line of lines) {
        if (line.madeToOrder) continue;
        if (line.variantId) {
          const reservation = await tx.productVariant.updateMany({
            where: {
              id: line.variantId,
              stockQuantity: { gte: line.quantity },
            },
            data: { stockQuantity: { decrement: line.quantity } },
          });
          if (reservation.count !== 1)
            throw new ConflictException(
              'Stock changed while checking out. Please review your quantities.',
            );
        } else {
          const reservation = await tx.product.updateMany({
            where: {
              id: line.productId,
              stockQuantity: { gte: line.quantity },
            },
            data: { stockQuantity: { decrement: line.quantity } },
          });
          if (reservation.count !== 1)
            throw new ConflictException(
              'Stock changed while checking out. Please review your quantities.',
            );
        }
      }

      const itemsTotalKobo = lines.reduce(
        (total, line) => total + line.totalKobo,
        0,
      );
      const totalKobo = itemsTotalKobo + shipping.priceKobo;
      if (!Number.isSafeInteger(totalKobo) || totalKobo <= 0)
        throw new BadRequestException('The order total is invalid');

      const customer = await this.findOrCreateCustomer(tx, dto, ctx);
      const order = await tx.productOrder.create({
        data: {
          reference,
          status:
            paymentMethod === 'BANK_TRANSFER'
              ? ProductOrderStatus.AWAITING_CUSTOMER
              : ProductOrderStatus.PENDING,
          customerId: customer.id,
          contactName: dto.contactName,
          contactEmail,
          contactPhone: dto.contactPhone,
          deliveryAddress: dto.deliveryAddress,
          deliveryCity: dto.deliveryCity,
          deliveryState: dto.deliveryState,
          deliveryDate,
          shippingOption: shipping.id,
          shippingKobo: shipping.priceKobo,
          paymentMethod,
          deliveryNotes: dto.deliveryNotes,
          customerNotes: dto.customerNotes,
          quotedAmountKobo: totalKobo,
          items: {
            create: lines.map((line) => ({
              productId: line.productId,
              variantId: line.variantId,
              description: line.description,
              quantity: line.quantity,
              unitPriceKobo: line.unitPriceKobo,
              totalKobo: line.totalKobo,
            })),
          },
        },
        include,
      });
      if (paymentMethod === 'BANK_TRANSFER') {
        return { order, payment: null };
      }
      const payment = await tx.payment.create({
        data: {
          productOrderId: order.id,
          reference: paymentReference,
          type: PaymentType.FULL,
          amountKobo: totalKobo,
          customerEmail: contactEmail!,
          expiresAt,
          metadata: { productOrderReference: order.reference },
        },
      });
      return { order, payment };
    });

    if (paymentMethod === 'BANK_TRANSFER' || !created.payment) {
      const settings = await this.prisma.businessSettings.findUnique({
        where: { key: 'default' },
      });
      await this.audit.log(ctx, {
        action: 'product-order.bank_transfer_selected',
        entityType: 'ProductOrder',
        entityId: created.order.id,
        actorLabel: 'customer',
        metadata: {
          reference,
          amountKobo: created.order.quotedAmountKobo,
        },
      });
      await this.notifications.notifyProductOrderReceived({
        id: created.order.id,
        reference: created.order.reference,
        customerId: created.order.customerId,
        contactName: created.order.contactName,
        contactEmail: created.order.contactEmail,
      });
      return {
        order: this.publicView(created.order),
        paymentMethod: 'BANK_TRANSFER' as const,
        bankAccount:
          settings?.bankName &&
          settings?.bankAccountName &&
          settings?.bankAccountNumber
            ? {
                bankName: settings.bankName,
                accountName: settings.bankAccountName,
                accountNumber: settings.bankAccountNumber,
              }
            : null,
      };
    }

    let payment: Awaited<ReturnType<PaystackService['initialize']>>;
    try {
      const frontendUrl = this.config
        .get('FRONTEND_URL', { infer: true })
        .split(',')[0]
        .trim()
        .replace(/\/$/, '');
      payment = await this.paystack.initialize({
        email: contactEmail!,
        amountKobo: created.payment.amountKobo,
        reference: created.payment.reference,
        callbackUrl: `${frontendUrl}/product-orders/confirmation?order=${encodeURIComponent(reference)}`,
        metadata: {
          productOrderReference: reference,
          paymentId: created.payment.id,
        },
      });
    } catch (error) {
      await this.releaseCheckout(created.payment.id, PaymentStatus.FAILED);
      throw error;
    }
    await this.prisma.payment.update({
      where: { id: created.payment.id },
      data: {
        authorizationUrl: payment.authorization_url,
        accessCode: payment.access_code,
      },
    });
    await this.audit.log(ctx, {
      action: 'product-order.checkout_started',
      entityType: 'ProductOrder',
      entityId: created.order.id,
      actorLabel: 'customer',
      metadata: {
        reference,
        paymentReference: created.payment.reference,
        amountKobo: created.payment.amountKobo,
      },
    });
    const order = await this.findOrder(reference);
    return {
      order: this.publicView(order),
      authorizationUrl: payment.authorization_url,
    };
  }

  private async findOrCreateCustomer(
    tx: Prisma.TransactionClient,
    dto: CreateProductOrderDto,
    ctx: RequestContext,
  ) {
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
    if (!customer)
      return tx.customer.create({
        data: {
          fullName: dto.contactName,
          email: dto.contactEmail,
          phone: dto.contactPhone,
        },
      });
    if (dto.contactEmail && !customer.email)
      return tx.customer.update({
        where: { id: customer.id },
        data: { email: dto.contactEmail },
      });
    return customer;
  }

  private async releaseCheckout(
    paymentId: string,
    status: 'ABANDONED' | 'FAILED',
  ) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!payment?.productOrderId || payment.status !== PaymentStatus.PENDING)
        return;
      await tx.$queryRaw`SELECT id FROM product_orders WHERE id = ${payment.productOrderId}::uuid FOR UPDATE`;
      const order = await tx.productOrder.findUnique({
        where: { id: payment.productOrderId },
        include: { items: true },
      });
      if (!order || order.status !== ProductOrderStatus.PENDING) return;
      await tx.payment.update({
        where: { id: payment.id },
        data: { status },
      });
      await tx.productOrder.update({
        where: { id: order.id },
        data: { status: ProductOrderStatus.CANCELLED },
      });
      await this.restoreStock(tx, order.items);
    });
  }

  private async restoreStock(
    tx: Prisma.TransactionClient,
    items: { productId: string | null; variantId: string | null; quantity: number }[],
  ) {
    for (const item of items) {
      if (!item.productId) continue;
      const product = await tx.product.findUnique({
        where: { id: item.productId },
        select: { madeToOrder: true },
      });
      if (product?.madeToOrder) continue;
      if (item.variantId) {
        await tx.productVariant.updateMany({
          where: { id: item.variantId },
          data: { stockQuantity: { increment: item.quantity } },
        });
      } else {
        await tx.product.updateMany({
          where: { id: item.productId },
          data: { stockQuantity: { increment: item.quantity } },
        });
      }
    }
  }

  async lookup(dto: LookupProductOrderDto) {
    const order = await this.findOrder(dto.reference);
    if (!this.contactMatches(order, dto.contact))
      throw new NotFoundException(
        'No product order found for that reference and contact',
      );
    return this.publicView(order);
  }

  async confirmTransfer(dto: ConfirmBankTransferDto, ctx: RequestContext) {
    const order = await this.findOrder(dto.reference);
    if (!this.contactMatches(order, dto.contact))
      throw new NotFoundException(
        'No product order found for that reference and contact',
      );
    if (order.paymentMethod !== 'BANK_TRANSFER')
      throw new BadRequestException(
        'This order is not using bank transfer payment',
      );
    if (
      order.status === ProductOrderStatus.UNDER_REVIEW ||
      order.status === ProductOrderStatus.CONFIRMED ||
      order.status === ProductOrderStatus.FULFILLED
    ) {
      return this.publicView(order);
    }
    if (order.status !== ProductOrderStatus.AWAITING_CUSTOMER)
      throw new BadRequestException(
        `Cannot confirm transfer for an order with status ${order.status}`,
      );

    const updated = await this.prisma.productOrder.update({
      where: { id: order.id },
      data: {
        status: ProductOrderStatus.UNDER_REVIEW,
        adminNotes: order.adminNotes
          ? `${order.adminNotes}\nCustomer confirmed bank transfer.`
          : 'Customer confirmed bank transfer.',
      },
      include,
    });
    await this.audit.log(ctx, {
      action: 'product-order.transfer_submitted',
      entityType: 'ProductOrder',
      entityId: order.id,
      actorLabel: 'customer',
      metadata: {
        reference: order.reference,
        amountKobo: order.quotedAmountKobo,
      },
    });
    return this.publicView(updated);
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
    return paginated(
      rows.map((row) => this.adminView(row)),
      total,
      q.page,
      q.limit,
    );
  }

  async get(id: string) {
    return this.adminView(await this.findOrderById(id));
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
    const order = await this.prisma.$transaction(async (tx) => {
      if (
        dto.status !== ProductOrderStatus.CANCELLED &&
        dto.status !== ProductOrderStatus.REJECTED
      ) {
        return tx.productOrder.update({
          where: { id },
          data: dto,
          include,
        });
      }

      const payment = await tx.payment.findFirst({
        where: { productOrderId: id, status: PaymentStatus.PENDING },
        orderBy: { createdAt: 'desc' },
      });
      if (!payment)
        return tx.productOrder.update({
          where: { id },
          data: dto,
          include,
        });

      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM product_orders WHERE id = ${id}::uuid FOR UPDATE`;
      const currentPayment = await tx.payment.findUnique({
        where: { id: payment.id },
      });
      const currentOrder = await tx.productOrder.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!currentOrder) throw new NotFoundException('Product order not found');
      if (currentPayment?.status === PaymentStatus.PENDING) {
        await tx.payment.update({
          where: { id: currentPayment.id },
          data: { status: PaymentStatus.ABANDONED },
        });
        if (currentOrder.status === ProductOrderStatus.PENDING)
          await this.restoreStock(tx, currentOrder.items);
      }
      return tx.productOrder.update({
        where: { id },
        data: dto,
        include,
      });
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
    return this.adminView(order);
  }
}
