import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ProductOrderStatus } from '../../generated/prisma/client.js';
import type { RequestContext } from '../../common/decorators/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PaystackService } from '../paystack/paystack.service.js';
import type { Env } from '../../config/env.validation.js';
import { ProductOrdersService } from './product-orders.service.js';

describe('ProductOrdersService', () => {
  it('reserves stock and initializes payment using the server-calculated total', async () => {
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const product = {
      id: 'product-id',
      name: 'Cleaning solution',
      isActive: true,
      stockQuantity: 4,
      minOrderQuantity: 1,
      priceKobo: 2500,
    };
    const order = {
      id: 'order-id',
      reference: 'BHO-261219-AB12C',
      status: ProductOrderStatus.PENDING,
      contactName: 'Ada',
      contactEmail: 'ada@example.com',
      customerNotes: null,
      deliveryAddress: '1 Main Street',
      deliveryCity: null,
      deliveryState: null,
      deliveryNotes: null,
      quotedAmountKobo: 5000,
      items: [
        {
          description: product.name,
          quantity: 2,
          unitPriceKobo: 2500,
          totalKobo: 5000,
        },
      ],
      payments: [
        {
          status: 'PENDING',
          expiresAt,
          authorizationUrl: 'https://paystack.test/checkout',
        },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      product: {
        findMany: vi.fn().mockResolvedValue([product]),
        updateMany,
      },
      customer: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: 'customer-id', email: 'ada@example.com' }),
      },
      productOrder: {
        create: vi.fn().mockResolvedValue(order),
      },
      payment: {
        create: vi
          .fn()
          .mockResolvedValue({ id: 'payment-id', amountKobo: 5000 }),
      },
    };
    const prisma = {
      $transaction: vi.fn(
        (callback: (transaction: typeof tx) => unknown) => callback(tx),
      ),
      productOrder: {
        findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(order),
      },
      payment: {
        update: vi.fn().mockResolvedValue({}),
      },
    } as unknown as PrismaService;
    const paystack = {
      initialize: vi.fn().mockResolvedValue({
        authorization_url: 'https://paystack.test/checkout',
        access_code: 'access-code',
      }),
    } as unknown as PaystackService;
    const audit = { log: vi.fn() } as unknown as AuditService;
    const service = new ProductOrdersService(
      prisma,
      audit,
      {} as NotificationsService,
      paystack,
      {
        get: vi.fn().mockReturnValue('https://broomz.test'),
      } as unknown as ConfigService<Env, true>,
    );

    const result = await service.checkout(
      {
        contactName: 'Ada',
        contactEmail: 'ada@example.com',
        contactPhone: '09073158159',
        deliveryAddress: '1 Main Street',
        items: [{ productId: 'product-id', quantity: 2 }],
      },
      {} as RequestContext,
    );

    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'product-id', stockQuantity: { gte: 2 } },
      data: { stockQuantity: { decrement: 2 } },
    });
    expect(paystack.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'ada@example.com',
        amountKobo: 5000,
      }),
    );
    expect(result.authorizationUrl).toBe('https://paystack.test/checkout');
  });

  it('requires a quote before moving an order to customer confirmation', async () => {
    const existing = {
      id: 'order-id',
      quotedAmountKobo: null,
    };
    const prisma = {
      productOrder: {
        findUnique: vi.fn().mockResolvedValue(existing),
        update: vi.fn(),
      },
    } as unknown as PrismaService;
    const audit = { log: vi.fn() } as unknown as AuditService;
    const notifications = {} as NotificationsService;
    const service = new ProductOrdersService(
      prisma,
      audit,
      notifications,
      {} as PaystackService,
      {} as ConfigService<Env, true>,
    );

    await expect(
      service.update(
        'order-id',
        { status: ProductOrderStatus.AWAITING_CUSTOMER },
        {} as RequestContext,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.productOrder.update).not.toHaveBeenCalled();
  });

  it('emails the customer when a product order quote is ready', async () => {
    const existing = {
      id: 'order-id',
      status: ProductOrderStatus.UNDER_REVIEW,
      quotedAmountKobo: null,
    };
    const order = {
      ...existing,
      reference: 'BHO-261218-AB12C',
      status: ProductOrderStatus.AWAITING_CUSTOMER,
      customerId: 'customer-id',
      contactName: 'Ada',
      contactEmail: 'ada@example.com',
      quotedAmountKobo: 300000,
      payments: [],
    };
    const update = vi.fn().mockResolvedValue(order);
    const prisma = {
      $transaction: vi.fn(
        (callback: (tx: { productOrder: { update: typeof update } }) => unknown) =>
          callback({ productOrder: { update } }),
      ),
      productOrder: {
        findUnique: vi.fn().mockResolvedValue(existing),
      },
    } as unknown as PrismaService;
    const audit = { log: vi.fn() } as unknown as AuditService;
    const notifications = {
      notifyProductOrderQuoted: vi.fn(),
    } as unknown as NotificationsService;
    const service = new ProductOrdersService(
      prisma,
      audit,
      notifications,
      {} as PaystackService,
      {} as ConfigService<Env, true>,
    );

    await service.update(
      'order-id',
      {
        status: ProductOrderStatus.AWAITING_CUSTOMER,
        quotedAmountKobo: 300000,
      },
      {} as RequestContext,
    );

    expect(notifications.notifyProductOrderQuoted).toHaveBeenCalledWith({
      id: 'order-id',
      reference: 'BHO-261218-AB12C',
      customerId: 'customer-id',
      contactName: 'Ada',
      contactEmail: 'ada@example.com',
      quotedAmountKobo: 300000,
    });
  });

  it('scopes a customer product request lookup to that customer', async () => {
    const prisma = {
      customer: {
        findUnique: vi.fn().mockResolvedValue({ id: 'customer-id' }),
      },
      productOrder: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const service = new ProductOrdersService(
      prisma,
      {} as AuditService,
      {} as NotificationsService,
      {} as PaystackService,
      {} as ConfigService<Env, true>,
    );

    await expect(
      service.myGet('user-id', 'BHO-261218-AB12C'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.productOrder.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          customerId: 'customer-id',
          reference: 'BHO-261218-AB12C',
        },
      }),
    );
  });
});
