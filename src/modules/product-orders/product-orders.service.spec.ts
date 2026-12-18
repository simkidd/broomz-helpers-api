import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProductOrderStatus } from '../../generated/prisma/client.js';
import type { RequestContext } from '../../common/decorators/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ProductOrdersService } from './product-orders.service.js';

describe('ProductOrdersService', () => {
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
    const service = new ProductOrdersService(prisma, audit, notifications);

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
    };
    const prisma = {
      productOrder: {
        findUnique: vi.fn().mockResolvedValue(existing),
        update: vi.fn().mockResolvedValue(order),
      },
    } as unknown as PrismaService;
    const audit = { log: vi.fn() } as unknown as AuditService;
    const notifications = {
      notifyProductOrderQuoted: vi.fn(),
    } as unknown as NotificationsService;
    const service = new ProductOrdersService(prisma, audit, notifications);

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
