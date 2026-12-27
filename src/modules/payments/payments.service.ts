import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  BookingStatus,
  NotificationType,
  PaymentStatus,
  PaymentType,
  Prisma,
  ProductOrderStatus,
  RefundStatus,
  RoleName,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  PaystackService,
  type PaystackTransaction,
} from '../paystack/paystack.service.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { applyStatus, paymentOptions } from '../bookings/booking-state.js';
import { randomCode } from '../../common/utils/crypto.js';
import { koboToNairaString } from '../../common/utils/money.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import type {
  AuthUser,
  RequestContext,
} from '../../common/decorators/index.js';
import type {
  CreateRefundDto,
  InitializePaymentDto,
  PaymentQueryDto,
} from './dto/payment.dto.js';

const REUSE_WINDOW_MS = 15 * 60_000;

interface ApplyOutcome {
  paymentId: string;
  bookingId?: string;
  productOrderId?: string;
  newlySucceeded: boolean;
  bookingConfirmed: boolean;
  lateProductOrderPayment: boolean;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackService,
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────────────────────── initialize ─────────────────────────────

  async initialize(
    dto: InitializePaymentDto,
    user: AuthUser | undefined,
    ctx: RequestContext,
  ) {
    const booking = await this.authorizedBooking(
      dto.bookingReference,
      dto.contact,
      user,
    );
    const option = paymentOptions(booking).find((o) => o.type === dto.type);
    if (!option) {
      throw new BadRequestException(
        booking.quotedAmountKobo === null
          ? 'This booking has not been quoted yet. Payment opens once the business approves your booking.'
          : `A ${dto.type} payment is not available for this booking right now`,
      );
    }
    const email = booking.contactEmail ?? dto.email;
    if (!email)
      throw new BadRequestException({
        message: 'An email address is required to pay online',
        error: 'Bad Request',
        details: { fields: { email: 'Required' } },
      });
    if (!booking.contactEmail)
      await this.prisma.booking.update({
        where: { id: booking.id },
        data: { contactEmail: email },
      });

    // Double-click / retry: hand back the checkout that is already open instead of creating another.
    const open = await this.prisma.payment.findFirst({
      where: {
        bookingId: booking.id,
        type: option.type,
        amountKobo: option.amountKobo,
        status: PaymentStatus.PENDING,
        authorizationUrl: { not: null },
        createdAt: { gt: new Date(Date.now() - REUSE_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (open) return this.initResponse(open, booking.reference);

    const reference = `BHP-${Date.now().toString(36).toUpperCase()}-${randomCode(6)}`;
    const payment = await this.prisma.payment.create({
      data: {
        bookingId: booking.id,
        reference,
        type: option.type,
        amountKobo: option.amountKobo,
        customerEmail: email,
        metadata: { bookingReference: booking.reference },
      },
    });
    try {
      const init = await this.paystack.initialize({
        email,
        amountKobo: option.amountKobo,
        reference,
        callbackUrl: `${this.paystack.callbackUrl}${this.paystack.callbackUrl.includes('?') ? '&' : '?'}booking=${encodeURIComponent(booking.reference)}`,
        metadata: {
          bookingReference: booking.reference,
          paymentType: option.type,
          paymentId: payment.id,
        },
      });
      const updated = await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          authorizationUrl: init.authorization_url,
          accessCode: init.access_code,
        },
      });
      await this.audit.log(ctx, {
        action: 'payment.initialized',
        entityType: 'Payment',
        entityId: payment.id,
        actorLabel: 'customer',
        metadata: {
          reference,
          type: option.type,
          amountKobo: option.amountKobo,
        },
      });
      return this.initResponse(updated, booking.reference);
    } catch (err) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.FAILED,
          gatewayResponse: 'Initialization failed',
        },
      });
      throw err;
    }
  }

  private initResponse(
    p: {
      reference: string;
      authorizationUrl: string | null;
      accessCode: string | null;
      amountKobo: number;
      type: PaymentType;
    },
    bookingReference: string,
  ) {
    return {
      reference: p.reference,
      authorizationUrl: p.authorizationUrl,
      accessCode: p.accessCode,
      amountKobo: p.amountKobo,
      currency: 'NGN',
      type: p.type,
      bookingReference,
      mode: this.paystack.mode,
    };
  }

  private async authorizedBooking(
    reference: string,
    contact: string | undefined,
    user: AuthUser | undefined,
  ) {
    const ref = reference.trim().toUpperCase();
    if (
      user &&
      user.role !== RoleName.CUSTOMER &&
      user.role !== RoleName.STAFF
    ) {
      const b = await this.prisma.booking.findUnique({
        where: { reference: ref },
      });
      if (b) return b;
    } else if (user?.role === RoleName.CUSTOMER) {
      const b = await this.prisma.booking.findFirst({
        where: { reference: ref, customer: { userId: user.id } },
      });
      if (b) return b;
    }
    if (!contact)
      throw new ForbiddenException(
        'Provide the phone number or email used on the booking',
      );
    return this.bookings.lookup(ref, contact);
  }

  // ───────────────────────────── verify / apply ─────────────────────────────

  /** Public verification: asks Paystack — never trusts the browser. */
  async verifyByReference(reference: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { reference },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    await this.verifyAndApply(reference);
    const fresh = await this.prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: { booking: true, productOrder: true },
    });
    const result = {
      reference: fresh.reference,
      type: fresh.type,
      status: fresh.status,
      amountKobo: fresh.amountKobo,
      amountRefundedKobo: fresh.amountRefundedKobo,
      currency: fresh.currency,
      paidAt: fresh.paidAt,
      gatewayResponse: fresh.gatewayResponse,
    };
    if (fresh.booking) {
      return {
        ...result,
        booking: {
          reference: fresh.booking.reference,
          status: fresh.booking.status,
          quotedAmountKobo: fresh.booking.quotedAmountKobo,
          amountPaidKobo: fresh.booking.amountPaidKobo,
          balanceKobo:
            fresh.booking.quotedAmountKobo === null
              ? null
              : Math.max(
                  0,
                  fresh.booking.quotedAmountKobo -
                    fresh.booking.amountPaidKobo,
                ),
        },
      };
    }
    if (fresh.productOrder) {
      return {
        ...result,
        productOrder: {
          reference: fresh.productOrder.reference,
          status: fresh.productOrder.status,
          quotedAmountKobo: fresh.productOrder.quotedAmountKobo,
        },
      };
    }
    throw new NotFoundException('Payment is not linked to an order');
  }

  /** Fetch the transaction from Paystack and record the result. Safe to call repeatedly (webhook + redirect both do). */
  async verifyAndApply(
    reference: string,
    source: 'verify' | 'webhook' | 'expiry' = 'verify',
  ) {
    const existing = await this.prisma.payment.findUnique({
      where: { reference },
    });
    if (!existing) throw new NotFoundException('Payment not found');
    if (
      existing.status === PaymentStatus.SUCCESS ||
      existing.status === PaymentStatus.REFUNDED ||
      existing.status === PaymentStatus.PARTIALLY_REFUNDED
    )
      return existing;
    const data = await this.paystack.verify(reference);
    const outcome = await this.applyTransaction(existing.id, data, source);
    await this.afterCommit(outcome);
    return this.prisma.payment.findUniqueOrThrow({
      where: { id: existing.id },
    });
  }

  private async applyTransaction(
    paymentId: string,
    data: PaystackTransaction,
    source: string,
  ): Promise<ApplyOutcome> {
    const flags = { mismatch: false, overpaid: false, closedBooking: false };
    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const p = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      const out: ApplyOutcome = {
        paymentId,
        ...(p.bookingId ? { bookingId: p.bookingId } : {}),
        ...(p.productOrderId ? { productOrderId: p.productOrderId } : {}),
        newlySucceeded: false,
        bookingConfirmed: false,
        lateProductOrderPayment: false,
      };
      if (p.status === PaymentStatus.SUCCESS) return out;

      if (data.status === 'success') {
        if (
          data.reference !== p.reference ||
          data.currency !== 'NGN' ||
          data.amount !== p.amountKobo
        ) {
          flags.mismatch = true;
          await tx.payment.update({
            where: { id: p.id },
            data: {
              status: PaymentStatus.FAILED,
              gatewayResponse: `Rejected: provider reported ${data.amount} ${data.currency}, expected ${p.amountKobo} NGN`,
              verifiedAt: new Date(),
            },
          });
          if (p.productOrderId)
            await this.releaseProductOrderReservation(tx, p.productOrderId);
          return out;
        }
        const paidAt = data.paid_at ? new Date(data.paid_at) : new Date();
        await tx.payment.update({
          where: { id: p.id },
          data: {
            status: PaymentStatus.SUCCESS,
            paystackTransactionId: String(data.id),
            channel: data.channel ?? null,
            gatewayResponse: data.gateway_response ?? null,
            paidAt,
            verifiedAt: new Date(),
          },
        });
        if (p.bookingId) {
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${p.bookingId}::uuid FOR UPDATE`;
          const b = await tx.booking.findUniqueOrThrow({
            where: { id: p.bookingId },
          });
          const paid = b.amountPaidKobo + p.amountKobo;
          if (b.quotedAmountKobo !== null && paid > b.quotedAmountKobo)
            flags.overpaid = true;
          await tx.booking.update({
            where: { id: b.id },
            data: { amountPaidKobo: paid },
          });
          if (b.status === BookingStatus.AWAITING_PAYMENT) {
            const required = b.depositRequiredKobo ?? b.quotedAmountKobo ?? 0;
            if (paid >= required) {
              await applyStatus(
                tx,
                b,
                BookingStatus.CONFIRMED,
                { label: 'paystack' },
                `Payment ${p.reference} verified`,
              );
              out.bookingConfirmed = true;
            }
          } else if (
            (
              [BookingStatus.CANCELLED, BookingStatus.REJECTED] as BookingStatus[]
            ).includes(b.status)
          ) {
            flags.closedBooking = true;
          }
        } else if (p.productOrderId) {
          await tx.$queryRaw`SELECT id FROM product_orders WHERE id = ${p.productOrderId}::uuid FOR UPDATE`;
          const order = await tx.productOrder.findUnique({
            where: { id: p.productOrderId },
            include: { items: true },
          });
          if (!order) throw new NotFoundException('Product order not found');
          const reservationExpired =
            p.status === PaymentStatus.ABANDONED ||
            (p.expiresAt !== null && paidAt > p.expiresAt) ||
            order.status !== ProductOrderStatus.PENDING;
          if (!reservationExpired) {
            await tx.productOrder.update({
              where: { id: order.id },
              data: { status: ProductOrderStatus.CONFIRMED },
            });
          } else {
            out.lateProductOrderPayment = true;
            if (order.status === ProductOrderStatus.PENDING) {
              await tx.productOrder.update({
                where: { id: order.id },
                data: { status: ProductOrderStatus.CANCELLED },
              });
              await this.restoreProductOrderStock(tx, order.items);
            }
          }
        }
        out.newlySucceeded = true;
        return out;
      }

      // NB: Paystack reports "abandoned" for any transaction that has not been paid *yet*, including
      // a customer who is still on the checkout page — so it must stay PENDING, not become terminal.
      const terminal = {
        failed: PaymentStatus.FAILED,
        reversed: PaymentStatus.FAILED,
      } as Record<string, PaymentStatus>;
      if (terminal[data.status]) {
        await tx.payment.update({
          where: { id: p.id },
          data: {
            status: terminal[data.status],
            gatewayResponse: data.gateway_response ?? data.status,
            verifiedAt: new Date(),
          },
        });
        if (p.productOrderId)
          await this.releaseProductOrderReservation(tx, p.productOrderId);
      }
      return out; // pending / ongoing: leave as PENDING
    });

    const ctx = { ip: undefined } as RequestContext;
    if (flags.mismatch)
      await this.audit.log(ctx, {
        action: 'payment.amount_mismatch',
        entityType: 'Payment',
        entityId: paymentId,
        actorLabel: 'paystack',
        metadata: {
          source,
          providerAmount: data.amount,
          currency: data.currency,
        },
      });
    if (flags.overpaid)
      await this.audit.log(ctx, {
        action: 'payment.overpaid',
        entityType: 'Payment',
        entityId: paymentId,
        actorLabel: 'paystack',
        metadata: {
          note: 'Booking total paid exceeds quotation — review for refund',
        },
      });
    if (flags.closedBooking)
      await this.audit.log(ctx, {
        action: 'payment.received_on_closed_booking',
        entityType: 'Payment',
        entityId: paymentId,
        actorLabel: 'paystack',
        metadata: {
          note: 'Booking was cancelled/rejected — refund likely needed',
        },
      });
    if (outcome.newlySucceeded)
      await this.audit.log(ctx, {
        action: 'payment.verified',
        entityType: 'Payment',
        entityId: paymentId,
        actorLabel: 'paystack',
        metadata: { source },
      });
    return outcome;
  }

  private async releaseProductOrderReservation(
    tx: Prisma.TransactionClient,
    productOrderId: string,
  ) {
    await tx.$queryRaw`SELECT id FROM product_orders WHERE id = ${productOrderId}::uuid FOR UPDATE`;
    const order = await tx.productOrder.findUnique({
      where: { id: productOrderId },
      include: { items: true },
    });
    if (!order || order.status !== ProductOrderStatus.PENDING) return;
    await tx.productOrder.update({
      where: { id: order.id },
      data: { status: ProductOrderStatus.CANCELLED },
    });
    await this.restoreProductOrderStock(tx, order.items);
  }

  private async restoreProductOrderStock(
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

  private async afterCommit(o: ApplyOutcome) {
    if (!o.newlySucceeded) return;
    if (o.lateProductOrderPayment) {
      try {
        await this.createRefund(
          o.paymentId,
          { reason: 'Product checkout expired before payment was confirmed' },
          { ip: undefined } as RequestContext,
        );
      } catch (error) {
        this.logger.error(
          `Automatic refund failed for late product payment ${o.paymentId}: ${(error as Error).message}`,
        );
        await this.audit.log(null, {
          action: 'product-order.late-payment-refund-failed',
          entityType: 'Payment',
          entityId: o.paymentId,
          actorLabel: 'paystack',
        });
      }
      return;
    }
    if (!o.bookingId) return;
    const p = await this.prisma.payment.findUniqueOrThrow({
      where: { id: o.paymentId },
    });
    await this.notifications.notifyBooking(
      NotificationType.PAYMENT_CONFIRMATION,
      o.bookingId,
      { amountKobo: p.amountKobo },
    );
    if (o.bookingConfirmed)
      await this.notifications.notifyBooking(
        NotificationType.BOOKING_CONFIRMED,
        o.bookingId,
      );
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async expireProductOrderCheckouts(now = new Date()) {
    if (process.env.NODE_ENV === 'test') return;
    const expired = await this.prisma.payment.findMany({
      where: {
        productOrderId: { not: null },
        status: PaymentStatus.PENDING,
        expiresAt: { lte: now },
      },
      select: { id: true, reference: true },
      orderBy: { expiresAt: 'asc' },
      take: 100,
    });

    for (const payment of expired) {
      try {
        await this.verifyAndApply(payment.reference, 'expiry');
        await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
          const current = await tx.payment.findUnique({
            where: { id: payment.id },
          });
          if (
            !current?.productOrderId ||
            current.status !== PaymentStatus.PENDING ||
            !current.expiresAt ||
            current.expiresAt > now
          )
            return;
          await tx.payment.update({
            where: { id: current.id },
            data: { status: PaymentStatus.ABANDONED },
          });
          await this.releaseProductOrderReservation(
            tx,
            current.productOrderId,
          );
        });
      } catch (error) {
        this.logger.warn(
          `Could not expire product checkout ${payment.reference}: ${(error as Error).message}`,
        );
      }
    }
  }

  // ───────────────────────────── refunds ─────────────────────────────

  async createRefund(
    paymentId: string,
    dto: CreateRefundDto,
    ctx: RequestContext,
  ) {
    const p = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { refunds: true },
    });
    if (!p) throw new NotFoundException('Payment not found');
    if (
      p.status !== PaymentStatus.SUCCESS &&
      p.status !== PaymentStatus.PARTIALLY_REFUNDED
    )
      throw new BadRequestException('Only successful payments can be refunded');
    const inFlight = p.refunds
      .filter((r) => r.status === RefundStatus.PENDING)
      .reduce((a, r) => a + r.amountKobo, 0);
    const refundable = p.amountKobo - p.amountRefundedKobo - inFlight;
    const amount = dto.amountKobo ?? refundable;
    if (amount <= 0 || amount > refundable)
      throw new BadRequestException(
        `Refundable amount remaining is ${koboToNairaString(refundable)}`,
      );

    const refund = await this.prisma.refund.create({
      data: {
        paymentId,
        amountKobo: amount,
        reason: dto.reason,
        createdById: ctx.user?.id,
      },
    });
    try {
      const res = await this.paystack.refund({
        transactionReference: p.reference,
        amountKobo: amount,
        reason: dto.reason,
      });
      const updated = await this.prisma.refund.update({
        where: { id: refund.id },
        data: { paystackRefundId: res.id ? String(res.id) : null },
      });
      await this.audit.log(ctx, {
        action: 'refund.initiated',
        entityType: 'Refund',
        entityId: refund.id,
        metadata: { paymentId, amountKobo: amount, reason: dto.reason },
      });
      return updated;
    } catch (err) {
      await this.prisma.refund.update({
        where: { id: refund.id },
        data: {
          status: RefundStatus.FAILED,
          failureReason: (err as Error).message.slice(0, 300),
        },
      });
      throw err;
    }
  }

  /** Webhook: refund.processed / refund.failed */
  async applyRefundEvent(
    event: 'refund.processed' | 'refund.failed' | 'refund.pending',
    data: { id?: number; transaction_reference?: string; amount?: number },
  ) {
    const refund =
      (data.id
        ? await this.prisma.refund.findUnique({
            where: { paystackRefundId: String(data.id) },
          })
        : null) ??
      (data.transaction_reference
        ? await this.prisma.refund.findFirst({
            where: {
              status: RefundStatus.PENDING,
              payment: { reference: data.transaction_reference },
            },
            orderBy: { createdAt: 'asc' },
          })
        : null);
    if (!refund) return false;
    if (event === 'refund.pending') return true;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM refunds WHERE id = ${refund.id}::uuid FOR UPDATE`;
      const r = await tx.refund.findUniqueOrThrow({ where: { id: refund.id } });
      if (r.status !== RefundStatus.PENDING) return; // idempotent
      if (event === 'refund.failed') {
        await tx.refund.update({
          where: { id: r.id },
          data: {
            status: RefundStatus.FAILED,
            failureReason: 'Rejected by provider',
          },
        });
        return;
      }
      await tx.refund.update({
        where: { id: r.id },
        data: {
          status: RefundStatus.PROCESSED,
          processedAt: new Date(),
          paystackRefundId:
            r.paystackRefundId ?? (data.id ? String(data.id) : null),
        },
      });
      const p = await tx.payment.findUniqueOrThrow({
        where: { id: r.paymentId },
      });
      const total = p.amountRefundedKobo + r.amountKobo;
      await tx.payment.update({
        where: { id: p.id },
        data: {
          amountRefundedKobo: total,
          status:
            total >= p.amountKobo
              ? PaymentStatus.REFUNDED
              : PaymentStatus.PARTIALLY_REFUNDED,
        },
      });
      if (p.bookingId) {
        await tx.booking.update({
          where: { id: p.bookingId },
          data: { amountRefundedKobo: { increment: r.amountKobo } },
        });
      }
    });
    await this.audit.log(null, {
      action: event === 'refund.failed' ? 'refund.failed' : 'refund.processed',
      entityType: 'Refund',
      entityId: refund.id,
      actorLabel: 'paystack',
    });
    return true;
  }

  // ───────────────────────────── admin reads ─────────────────────────────

  async list(q: PaymentQueryDto) {
    const where: Prisma.PaymentWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.bookingId ? { bookingId: q.bookingId } : {}),
      ...(q.productOrderId ? { productOrderId: q.productOrderId } : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search, mode: 'insensitive' } },
              { customerEmail: { contains: q.search, mode: 'insensitive' } },
              {
                booking: {
                  reference: { contains: q.search, mode: 'insensitive' },
                },
              },
              {
                booking: {
                  contactName: { contains: q.search, mode: 'insensitive' },
                },
              },
              {
                productOrder: {
                  reference: { contains: q.search, mode: 'insensitive' },
                },
              },
              {
                productOrder: {
                  contactName: { contains: q.search, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: {
          booking: {
            select: {
              id: true,
              reference: true,
              contactName: true,
              status: true,
              quotedAmountKobo: true,
              amountPaidKobo: true,
            },
          },
          productOrder: {
            select: {
              id: true,
              reference: true,
              contactName: true,
              status: true,
              quotedAmountKobo: true,
            },
          },
          refunds: true,
        },
        orderBy: orderBy(
          q,
          ['createdAt', 'paidAt', 'amountKobo', 'status'],
          'createdAt',
        ),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.payment.count({ where }),
    ]);
    return paginated(rows, total, q.page, q.limit);
  }

  async get(id: string) {
    const p = await this.prisma.payment.findUnique({
      where: { id },
      include: { booking: true, productOrder: true, refunds: true },
    });
    if (!p) throw new NotFoundException('Payment not found');
    return p;
  }

  status() {
    return {
      provider: 'paystack',
      configured: this.paystack.isConfigured(),
      mode: this.paystack.mode,
    };
  }
}

export { ConflictException };
