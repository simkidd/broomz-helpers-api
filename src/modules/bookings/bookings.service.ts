import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  Prisma,
  RoleName,
  ServiceKind,
  type Booking,
  type Service,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { AvailabilityService } from '../availability/availability.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { depositForQuote } from '../services/services.service.js';
import {
  LOCATION_OPTIONAL_KINDS,
  validateBookingDetails,
  type BookingField,
} from '../services/booking-fields.js';
import { orderBy } from '../../common/dto/pagination.dto.js';
import { paginated, skipTake } from '../../common/utils/pagination.js';
import { normalizePhone } from '../../common/utils/text.js';
import { randomCode } from '../../common/utils/crypto.js';
import { addDays, zonedTimeToUtc } from '../../common/utils/time.js';
import type { AuthUser, RequestContext } from '../../common/decorators/index.js';
import {
  CUSTOMER_CANCELLABLE,
  RESCHEDULABLE,
  TERMINAL,
  TRANSITIONS,
  applyStatus,
  isExclusionViolation,
  paymentOptions,
} from './booking-state.js';
import type {
  ApproveBookingDto,
  BookingQueryDto,
  CreateBookingDto,
} from './dto/booking.dto.js';

const adminInclude = {
  service: {
    select: {
      id: true,
      name: true,
      slug: true,
      kind: true,
      pricingModel: true,
    },
  },
  customer: true,
  items: {
    include: { product: { select: { id: true, name: true, slug: true } } },
  },
  assignments: {
    where: { releasedAt: null },
    include: {
      staffProfile: {
        include: {
          user: {
            select: { id: true, firstName: true, lastName: true, phone: true },
          },
        },
      },
    },
  },
} satisfies Prisma.BookingInclude;

const detailInclude = {
  ...adminInclude,
  history: { orderBy: { createdAt: 'asc' } },
  notes: {
    orderBy: { createdAt: 'desc' },
    include: {
      author: { select: { id: true, firstName: true, lastName: true } },
    },
  },
  payments: { orderBy: { createdAt: 'desc' }, include: { refunds: true } },
} satisfies Prisma.BookingInclude;

type FullBooking = Prisma.BookingGetPayload<{ include: typeof detailInclude }>;

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly availability: AvailabilityService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────────────────────── helpers ─────────────────────────────

  private actor(ctx: RequestContext | null, fallback = 'customer') {
    return ctx?.user
      ? {
          id: ctx.user.id,
          label: `${ctx.user.firstName} ${ctx.user.lastName}`.trim(),
        }
      : { id: null, label: fallback };
  }

  private async localDate(at: Date): Promise<string> {
    const s = await this.settings.get();
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: s.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(at);
  }

  private async newReference(): Promise<string> {
    const now = new Date();
    const yymmdd = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    for (let i = 0; i < 8; i++) {
      const ref = `BH-${yymmdd}-${randomCode(5)}`;
      if (
        !(await this.prisma.booking.findUnique({
          where: { reference: ref },
          select: { id: true },
        }))
      )
        return ref;
    }
    throw new ConflictException(
      'Could not allocate a booking reference. Please try again.',
    );
  }

  private contactMatches(
    b: Pick<Booking, 'contactEmail' | 'contactPhone'>,
    contact: string,
  ): boolean {
    const c = contact.trim();
    if (c.includes('@'))
      return (
        !!b.contactEmail && b.contactEmail.toLowerCase() === c.toLowerCase()
      );
    const phone = normalizePhone(c);
    return !!phone && phone === b.contactPhone;
  }

  /** Customer-facing view: no internal notes, no staff details beyond what the customer needs. */
  toPublicView(b: FullBooking) {
    return {
      id: b.id,
      reference: b.reference,
      status: b.status,
      service: { id: b.service.id, name: b.service.name, slug: b.service.slug },
      scheduledStart: b.scheduledStart,
      scheduledEnd: b.scheduledEnd,
      contact: {
        name: b.contactName,
        email: b.contactEmail,
        phone: b.contactPhone,
      },
      location: {
        addressLine: b.addressLine,
        city: b.city,
        state: b.state,
        notes: b.locationNotes,
      },
      details: b.details,
      customerNotes: b.customerNotes,
      items: b.items.map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitPriceKobo: i.unitPriceKobo,
        totalKobo: i.totalKobo,
      })),
      currency: b.currency,
      quotedAmountKobo: b.quotedAmountKobo,
      depositRequiredKobo: b.depositRequiredKobo,
      amountPaidKobo: b.amountPaidKobo,
      balanceKobo:
        b.quotedAmountKobo === null
          ? null
          : Math.max(0, b.quotedAmountKobo - b.amountPaidKobo),
      paymentOptions: paymentOptions(b),
      rejectionReason: b.rejectionReason,
      cancellationReason: b.cancellationReason,
      canCancel: CUSTOMER_CANCELLABLE.includes(b.status),
      canReschedule:
        RESCHEDULABLE.includes(b.status) &&
        b.rescheduleCount < 3 &&
        !!b.scheduledStart,
      history: b.history.map((h) => ({
        status: h.toStatus,
        note:
          h.actorLabel === 'customer' ||
          h.actorLabel === 'system' ||
          h.actorLabel === 'paystack'
            ? h.note
            : null,
        at: h.createdAt,
      })),
      payments: b.payments.map((p) => ({
        reference: p.reference,
        type: p.type,
        status: p.status,
        amountKobo: p.amountKobo,
        paidAt: p.paidAt,
      })),
      createdAt: b.createdAt,
    };
  }

  private async loadFull(
    where: Prisma.BookingWhereUniqueInput,
  ): Promise<FullBooking> {
    const b = await this.prisma.booking.findUnique({
      where,
      include: detailInclude,
    });
    if (!b) throw new NotFoundException('Booking not found');
    return b;
  }

  // ───────────────────────────── create ─────────────────────────────

  async create(dto: CreateBookingDto, ctx: RequestContext) {
    if (!dto.serviceId && !dto.serviceSlug)
      throw new BadRequestException('serviceId or serviceSlug is required');
    const service = await this.prisma.service.findFirst({
      where: {
        isActive: true,
        category: { isActive: true },
        ...(dto.serviceId ? { id: dto.serviceId } : { slug: dto.serviceSlug }),
      },
    });
    if (!service)
      throw new NotFoundException(
        'Service not found or not currently available',
      );

    if (!LOCATION_OPTIONAL_KINDS.includes(service.kind) && !dto.addressLine) {
      throw new BadRequestException({
        message: 'Service location is required',
        error: 'Bad Request',
        details: { fields: { addressLine: 'Service location is required' } },
      });
    }
    const details = validateBookingDetails(
      service.bookingFields as unknown as BookingField[],
      dto.details,
    );

    // Product lines
    let itemRows: {
      productId: string;
      description: string;
      quantity: number;
      unitPriceKobo: number | null;
      totalKobo: number | null;
    }[] = [];
    let autoQuote: number | null = null;
    if (service.kind === ServiceKind.PRODUCT_ORDER) {
      if (!dto.items?.length)
        throw new BadRequestException('Select at least one product to order');
      const products = await this.prisma.product.findMany({
        where: {
          id: { in: dto.items.map((i) => i.productId) },
          isActive: true,
        },
      });
      const map = new Map(products.map((p) => [p.id, p]));
      let total = 0;
      let allPriced = true;
      for (const line of dto.items) {
        const p = map.get(line.productId);
        if (!p)
          throw new BadRequestException(
            `Product ${line.productId} is not available`,
          );
        if (!p.inStock)
          throw new BadRequestException(`${p.name} is currently out of stock`);
        if (line.quantity < p.minOrderQuantity)
          throw new BadRequestException(
            `Minimum order for ${p.name} is ${p.minOrderQuantity}`,
          );
        const lineTotal =
          p.priceKobo === null ? null : p.priceKobo * line.quantity;
        if (lineTotal === null) allPriced = false;
        else total += lineTotal;
        itemRows.push({
          productId: p.id,
          description: p.name,
          quantity: line.quantity,
          unitPriceKobo: p.priceKobo,
          totalKobo: lineTotal,
        });
      }
      autoQuote = allPriced ? total : null;
    } else if (dto.items?.length) {
      throw new BadRequestException(
        'Items can only be ordered through a product-order service',
      );
    }

    // Schedule
    let start: Date | undefined;
    if (service.requiresScheduling) {
      if (!dto.scheduledStart)
        throw new BadRequestException({
          message: 'Please choose a date and time slot',
          error: 'Bad Request',
          details: { fields: { scheduledStart: 'Required' } },
        });
      start = new Date(dto.scheduledStart);
    }

    const reference = await this.newReference();
    const booking = await this.prisma.$transaction(async (tx) => {
      let window: { start: Date; end: Date; blockedUntil: Date } | undefined;
      if (start) {
        await this.availability.lockServiceDay(
          tx,
          service.id,
          await this.localDate(start),
        );
        const slot = await this.availability.assertSlotFree(tx, service, start);
        window = {
          start: slot.start,
          end: slot.end,
          blockedUntil: slot.blockedUntil,
        };
      }

      // Customer record: logged-in customers keep their own; guests are matched on email/phone.
      let customer =
        ctx.user?.role === RoleName.CUSTOMER
          ? await tx.customer.findUnique({ where: { userId: ctx.user.id } })
          : null;
      if (!customer) {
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
          customer = await tx.customer.create({
            data: {
              fullName: dto.contactName,
              email: dto.contactEmail,
              phone: dto.contactPhone,
            },
          });
        else if (dto.contactEmail && !customer.email)
          customer = await tx.customer.update({
            where: { id: customer.id },
            data: { email: dto.contactEmail },
          });
      }

      const created = await tx.booking.create({
        data: {
          reference,
          serviceId: service.id,
          customerId: customer.id,
          contactName: dto.contactName,
          contactEmail: dto.contactEmail,
          contactPhone: dto.contactPhone,
          addressLine: dto.addressLine,
          city: dto.city,
          state: dto.state,
          locationNotes: dto.locationNotes,
          scheduledStart: window?.start,
          scheduledEnd: window?.end,
          blockedUntil: window?.blockedUntil,
          details: details as Prisma.InputJsonValue,
          customerNotes: dto.customerNotes,
          quotedAmountKobo: autoQuote,
          items: itemRows.length ? { create: itemRows } : undefined,
        },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: created.id,
          toStatus: BookingStatus.PENDING,
          actorId: ctx.user?.id ?? null,
          actorLabel: ctx.user ? 'customer' : 'customer',
          note: 'Booking submitted',
        },
      });
      return created;
    });

    await this.audit.log(ctx, {
      action: 'booking.created',
      entityType: 'Booking',
      entityId: booking.id,
      actorLabel: 'customer',
      metadata: { reference, service: service.slug },
    });
    await this.notifications.notifyBooking(
      NotificationType.BOOKING_RECEIVED,
      booking.id,
    );
    return this.toPublicView(await this.loadFull({ id: booking.id }));
  }

  // ───────────────────────────── customer access ─────────────────────────────

  async lookup(reference: string, contact: string) {
    const b = await this.prisma.booking.findUnique({
      where: { reference: reference.trim().toUpperCase() },
      include: detailInclude,
    });
    // Same error for "no such booking" and "wrong contact" so references can't be probed.
    if (!b || !this.contactMatches(b, contact))
      throw new NotFoundException(
        'No booking found for that reference and contact',
      );
    return b;
  }

  async lookupPublic(reference: string, contact: string) {
    return this.toPublicView(await this.lookup(reference, contact));
  }

  async listMine(user: AuthUser, q: BookingQueryDto) {
    const customer = await this.prisma.customer.findUnique({
      where: { userId: user.id },
    });
    if (!customer) return paginated([], 0, q.page, q.limit);
    const where: Prisma.BookingWhereInput = { customerId: customer.id };
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: detailInclude,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.booking.count({ where }),
    ]);
    return paginated(
      rows.map((r) => this.toPublicView(r)),
      total,
      q.page,
      q.limit,
    );
  }

  async getMine(user: AuthUser, reference: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { userId: user.id },
    });
    const b = await this.prisma.booking.findFirst({
      where: {
        reference: reference.toUpperCase(),
        customerId: customer?.id ?? '00000000-0000-0000-0000-000000000000',
      },
      include: detailInclude,
    });
    if (!b) throw new NotFoundException('Booking not found');
    return this.toPublicView(b);
  }

  /** Attach a guest booking to the signed-in customer account (proof: reference + the booking's contact). */
  async claim(
    user: AuthUser,
    reference: string,
    contact: string,
    ctx: RequestContext,
  ) {
    const b = await this.lookup(reference, contact);
    const customer = await this.prisma.customer.findUnique({
      where: { userId: user.id },
    });
    if (!customer)
      throw new ForbiddenException('Only customer accounts can claim bookings');
    await this.prisma.booking.update({
      where: { id: b.id },
      data: { customerId: customer.id },
    });
    await this.audit.log(ctx, {
      action: 'booking.claimed',
      entityType: 'Booking',
      entityId: b.id,
    });
    return this.toPublicView(await this.loadFull({ id: b.id }));
  }

  async customerCancel(
    reference: string,
    contact: string,
    reason: string | undefined,
    ctx: RequestContext,
  ) {
    const b = await this.lookup(reference, contact);
    if (!CUSTOMER_CANCELLABLE.includes(b.status))
      throw new BadRequestException(
        'This booking can no longer be cancelled online. Please call us.',
      );
    await this.cancelInternal(
      b.id,
      reason,
      { id: null, label: 'customer' },
      'customer',
      ctx,
    );
    return this.toPublicView(await this.loadFull({ id: b.id }));
  }

  async customerReschedule(
    reference: string,
    contact: string,
    start: string,
    reason: string | undefined,
    ctx: RequestContext,
  ) {
    const b = await this.lookup(reference, contact);
    if (!RESCHEDULABLE.includes(b.status) || !b.scheduledStart)
      throw new BadRequestException(
        'This booking cannot be rescheduled online. Please call us.',
      );
    if (b.rescheduleCount >= 3)
      throw new BadRequestException(
        'This booking has been rescheduled the maximum number of times. Please call us.',
      );
    const s = await this.settings.get();
    if (
      b.scheduledStart.getTime() - Date.now() <
      s.minNoticeHours * 3_600_000
    ) {
      throw new BadRequestException(
        `Bookings can only be rescheduled at least ${s.minNoticeHours} hours before the start time. Please call us.`,
      );
    }
    await this.rescheduleInternal(
      b.id,
      new Date(start),
      reason,
      { id: null, label: 'customer' },
      ctx,
    );
    return this.toPublicView(await this.loadFull({ id: b.id }));
  }

  // ───────────────────────────── admin queries ─────────────────────────────

  async list(q: BookingQueryDto, user: AuthUser) {
    const s = await this.settings.get();
    const statuses = q.status
      ? (q.status
          .split(',')
          .map((x) => x.trim())
          .filter((x) => x in BookingStatus) as BookingStatus[])
      : [];
    const and: Prisma.BookingWhereInput[] = [];
    if (statuses.length) and.push({ status: { in: statuses } });
    if (q.serviceId) and.push({ serviceId: q.serviceId });
    if (q.customerId) and.push({ customerId: q.customerId });
    if (q.from)
      and.push({
        scheduledStart: { gte: zonedTimeToUtc(q.from, '00:00', s.timezone) },
      });
    if (q.to)
      and.push({
        scheduledStart: {
          lt: zonedTimeToUtc(addDays(q.to, 1), '00:00', s.timezone),
        },
      });
    if (q.search) {
      and.push({
        OR: [
          { reference: { contains: q.search, mode: 'insensitive' } },
          { contactName: { contains: q.search, mode: 'insensitive' } },
          { contactPhone: { contains: q.search.replace(/\s/g, '') } },
          { contactEmail: { contains: q.search, mode: 'insensitive' } },
        ],
      });
    }
    // Field staff only ever see bookings assigned to them.
    if (user.role === RoleName.STAFF)
      and.push({
        assignments: {
          some: { releasedAt: null, staffProfile: { userId: user.id } },
        },
      });
    else if (q.staffProfileId)
      and.push({
        assignments: {
          some: { releasedAt: null, staffProfileId: q.staffProfileId },
        },
      });
    const where: Prisma.BookingWhereInput = and.length ? { AND: and } : {};
    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: adminInclude,
        orderBy: orderBy(
          q,
          [
            'createdAt',
            'scheduledStart',
            'status',
            'reference',
            'quotedAmountKobo',
          ],
          'createdAt',
        ),
        ...skipTake(q.page, q.limit),
      }),
      this.prisma.booking.count({ where }),
    ]);
    return paginated(
      rows.map((r) => this.withBalance(r)),
      total,
      q.page,
      q.limit,
    );
  }

  private withBalance<T extends Booking>(b: T) {
    return {
      ...b,
      balanceKobo:
        b.quotedAmountKobo === null
          ? null
          : Math.max(0, b.quotedAmountKobo - b.amountPaidKobo),
    };
  }

  async getAdmin(id: string, user: AuthUser) {
    const b = await this.loadFull({ id });
    if (
      user.role === RoleName.STAFF &&
      !b.assignments.some((a) => a.staffProfile.userId === user.id)
    )
      throw new NotFoundException('Booking not found');
    return {
      ...this.withBalance(b),
      paymentOptions: paymentOptions(b),
      allowedTransitions: TRANSITIONS[b.status],
    };
  }

  // ───────────────────────────── admin actions ─────────────────────────────

  private async mustGet(id: string) {
    const b = await this.prisma.booking.findUnique({
      where: { id },
      include: { service: true },
    });
    if (!b) throw new NotFoundException('Booking not found');
    return b;
  }

  async setStatus(
    id: string,
    to: BookingStatus,
    note: string | undefined,
    user: AuthUser,
    ctx: RequestContext,
  ) {
    const allowed: BookingStatus[] = [
      BookingStatus.UNDER_REVIEW,
      BookingStatus.AWAITING_QUOTE,
      BookingStatus.IN_PROGRESS,
      BookingStatus.COMPLETED,
    ];
    if (!allowed.includes(to))
      throw new BadRequestException(
        `Use the dedicated endpoint for ${to} (approve / reject / cancel / assign)`,
      );
    const b = await this.mustGet(id);
    if (user.role === RoleName.STAFF) {
      if (to !== BookingStatus.IN_PROGRESS && to !== BookingStatus.COMPLETED)
        throw new ForbiddenException(
          'Staff can only start or complete their assigned bookings',
        );
      const mine = await this.prisma.bookingAssignment.count({
        where: {
          bookingId: id,
          releasedAt: null,
          staffProfile: { userId: user.id },
        },
      });
      if (!mine)
        throw new ForbiddenException('You are not assigned to this booking');
    }
    await this.prisma.$transaction((tx) =>
      applyStatus(tx, b, to, this.actor(ctx), note),
    );
    await this.audit.log(ctx, {
      action: `booking.status_${to.toLowerCase()}`,
      entityType: 'Booking',
      entityId: id,
      metadata: { from: b.status, to, note },
    });
    if (to === BookingStatus.COMPLETED)
      await this.notifications.notifyBooking(
        NotificationType.BOOKING_COMPLETED,
        id,
      );
    return this.getAdmin(id, user);
  }

  async approve(
    id: string,
    dto: ApproveBookingDto,
    user: AuthUser,
    ctx: RequestContext,
  ) {
    const b = await this.mustGet(id);
    if (
      ![
        BookingStatus.PENDING,
        BookingStatus.UNDER_REVIEW,
        BookingStatus.AWAITING_QUOTE,
      ].includes(b.status as never)
    ) {
      throw new BadRequestException(
        `A booking that is ${b.status} cannot be approved`,
      );
    }
    const svc = b.service;
    let quoted =
      dto.quotedAmountKobo ??
      b.quotedAmountKobo ??
      (svc.pricingModel === 'FIXED' ? svc.basePriceKobo : null);
    const paymentRequired = dto.paymentRequired ?? true;

    let deposit: number | null = null;
    let next: BookingStatus = BookingStatus.CONFIRMED;
    if (paymentRequired) {
      // Quotation services never request payment until an admin has set the amount.
      if (quoted === null)
        throw new BadRequestException(
          'A quotation amount is required before requesting payment. Provide quotedAmountKobo, or set paymentRequired=false to confirm without online payment.',
        );
      deposit =
        dto.depositRequiredKobo ?? depositForQuote(svc, quoted) ?? quoted;
      if (deposit > quoted)
        throw new BadRequestException(
          'The deposit cannot exceed the quoted amount',
        );
      next = BookingStatus.AWAITING_PAYMENT;
    } else if (dto.quotedAmountKobo === undefined) {
      quoted = b.quotedAmountKobo; // keep any amount already on file
    }

    await this.prisma.$transaction((tx) =>
      applyStatus(tx, b, next, this.actor(ctx), dto.note ?? 'Approved', {
        quotedAmountKobo: quoted,
        depositRequiredKobo: paymentRequired ? deposit : null,
      }),
    );
    await this.audit.log(ctx, {
      action: 'booking.approved',
      entityType: 'Booking',
      entityId: id,
      metadata: { quoted, deposit, paymentRequired },
    });
    if (next === BookingStatus.AWAITING_PAYMENT) {
      await this.notifications.notifyBooking(
        NotificationType.PAYMENT_REQUEST,
        id,
        { amountKobo: deposit! },
      );
    } else {
      await this.notifications.notifyBooking(
        NotificationType.BOOKING_APPROVED,
        id,
      );
      await this.notifications.notifyBooking(
        NotificationType.BOOKING_CONFIRMED,
        id,
      );
    }
    return this.getAdmin(id, user);
  }

  async reject(
    id: string,
    reason: string,
    user: AuthUser,
    ctx: RequestContext,
  ) {
    const b = await this.mustGet(id);
    await this.prisma.$transaction(async (tx) => {
      await applyStatus(
        tx,
        b,
        BookingStatus.REJECTED,
        this.actor(ctx),
        reason,
        { rejectionReason: reason },
      );
      await tx.bookingAssignment.updateMany({
        where: { bookingId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
    });
    await this.audit.log(ctx, {
      action: 'booking.rejected',
      entityType: 'Booking',
      entityId: id,
      metadata: { reason },
    });
    await this.notifications.notifyBooking(
      NotificationType.BOOKING_REJECTED,
      id,
      { reason },
    );
    return this.getAdmin(id, user);
  }

  async cancel(
    id: string,
    reason: string | undefined,
    user: AuthUser,
    ctx: RequestContext,
  ) {
    await this.cancelInternal(id, reason, this.actor(ctx), user.email, ctx);
    return this.getAdmin(id, user);
  }

  private async cancelInternal(
    id: string,
    reason: string | undefined,
    actor: { id: string | null; label: string },
    cancelledBy: string,
    ctx: RequestContext,
  ) {
    const b = await this.mustGet(id);
    await this.prisma.$transaction(async (tx) => {
      await applyStatus(tx, b, BookingStatus.CANCELLED, actor, reason, {
        cancellationReason: reason,
        cancelledBy,
      });
      await tx.bookingAssignment.updateMany({
        where: { bookingId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
    });
    await this.audit.log(ctx, {
      action: 'booking.cancelled',
      entityType: 'Booking',
      entityId: id,
      actorLabel: 'customer',
      metadata: { reason, by: cancelledBy, paidKobo: b.amountPaidKobo },
    });
    await this.notifications.notifyBooking(
      NotificationType.BOOKING_CANCELLED,
      id,
      { reason },
    );
  }

  async reschedule(
    id: string,
    start: Date,
    reason: string | undefined,
    user: AuthUser,
    ctx: RequestContext,
  ) {
    await this.rescheduleInternal(id, start, reason, this.actor(ctx), ctx);
    return this.getAdmin(id, user);
  }

  private async rescheduleInternal(
    id: string,
    start: Date,
    reason: string | undefined,
    actor: { id: string | null; label: string },
    ctx: RequestContext,
  ) {
    const b = await this.mustGet(id);
    if (!RESCHEDULABLE.includes(b.status))
      throw new BadRequestException(
        `A booking that is ${b.status} cannot be rescheduled`,
      );
    if (!b.service.requiresScheduling)
      throw new BadRequestException('This service is not scheduled');
    const releasedStaff = await this.prisma.$transaction(async (tx) => {
      await this.availability.lockServiceDay(
        tx,
        b.serviceId,
        await this.localDate(start),
      );
      const slot = await this.availability.assertSlotFree(
        tx,
        b.service,
        start,
        id,
      );
      const released = await tx.bookingAssignment.updateMany({
        where: { bookingId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
      await tx.booking.update({
        where: { id },
        data: {
          scheduledStart: slot.start,
          scheduledEnd: slot.end,
          blockedUntil: slot.blockedUntil,
          rescheduleCount: { increment: 1 },
          reminderSentAt: null,
        },
      });
      // Assignments were tied to the old window, so they are released and staff must be re-assigned.
      const status =
        released.count > 0 && b.status === BookingStatus.ASSIGNED
          ? BookingStatus.CONFIRMED
          : b.status;
      if (status !== b.status)
        await tx.booking.update({ where: { id }, data: { status } });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: id,
          fromStatus: b.status,
          toStatus: status,
          actorId: actor.id,
          actorLabel: actor.label,
          note: `Rescheduled${reason ? `: ${reason}` : ''}${released.count ? ' (staff assignments released — reassign required)' : ''}`,
        },
      });
      return released.count;
    });
    await this.audit.log(ctx, {
      action: 'booking.rescheduled',
      entityType: 'Booking',
      entityId: id,
      metadata: {
        newStart: start.toISOString(),
        reason,
        releasedAssignments: releasedStaff,
      },
    });
    await this.notifications.notifyBooking(
      NotificationType.BOOKING_RESCHEDULED,
      id,
      { reason },
    );
  }

  async assign(
    id: string,
    staffProfileIds: string[],
    user: AuthUser,
    ctx: RequestContext,
  ) {
    const b = await this.mustGet(id);
    if (!b.scheduledStart || !b.scheduledEnd || !b.blockedUntil)
      throw new BadRequestException(
        'Only scheduled bookings can be assigned to staff',
      );
    if (
      !(
        [
          BookingStatus.CONFIRMED,
          BookingStatus.ASSIGNED,
          BookingStatus.IN_PROGRESS,
        ] as BookingStatus[]
      ).includes(b.status)
    ) {
      throw new BadRequestException(
        'Staff can be assigned once the booking is confirmed',
      );
    }
    const ids = [...new Set(staffProfileIds)].sort(); // consistent lock order avoids deadlocks
    try {
      await this.prisma.$transaction(async (tx) => {
        for (const sid of ids) {
          await this.availability.lockStaff(tx, sid);
          const staff = await tx.staffProfile.findUnique({
            where: { id: sid },
            include: { user: true },
          });
          if (!staff)
            throw new NotFoundException(`Staff member ${sid} not found`);
          const name = `${staff.user.firstName} ${staff.user.lastName}`;
          if (!staff.isBookable || !staff.user.isActive)
            throw new BadRequestException(
              `${name} is not available for assignment`,
            );
          if (
            await tx.bookingAssignment.findFirst({
              where: { bookingId: id, staffProfileId: sid, releasedAt: null },
            })
          )
            continue;
          const avail = await this.availability.isStaffAvailable(
            tx,
            sid,
            b.scheduledStart!,
            b.scheduledEnd!,
          );
          if (!avail.ok)
            throw new ConflictException(
              `${name} cannot take this booking: ${avail.reason}`,
            );
          const clash = await tx.bookingAssignment.findFirst({
            where: {
              staffProfileId: sid,
              releasedAt: null,
              startsAt: { lt: b.blockedUntil! },
              endsAt: { gt: b.scheduledStart! },
              bookingId: { not: id },
            },
            include: { booking: { select: { reference: true } } },
          });
          if (clash)
            throw new ConflictException(
              `${name} is already assigned to booking ${clash.booking.reference} at that time`,
            );
          await tx.bookingAssignment.create({
            data: {
              bookingId: id,
              staffProfileId: sid,
              assignedById: user.id,
              startsAt: b.scheduledStart!,
              endsAt: b.blockedUntil!,
            },
          });
        }
        if (b.status === BookingStatus.CONFIRMED)
          await applyStatus(
            tx,
            b,
            BookingStatus.ASSIGNED,
            this.actor(ctx),
            'Staff assigned',
          );
      });
    } catch (e) {
      if (isExclusionViolation(e))
        throw new ConflictException(
          'A selected staff member is already assigned to another booking at that time',
        );
      throw e;
    }
    await this.audit.log(ctx, {
      action: 'booking.staff_assigned',
      entityType: 'Booking',
      entityId: id,
      metadata: { staffProfileIds: ids },
    });
    return this.getAdmin(id, user);
  }

  async unassign(
    id: string,
    assignmentId: string,
    user: AuthUser,
    ctx: RequestContext,
  ) {
    const b = await this.mustGet(id);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.bookingAssignment.updateMany({
        where: { id: assignmentId, bookingId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
      if (res.count === 0)
        throw new NotFoundException('Active assignment not found');
      const remaining = await tx.bookingAssignment.count({
        where: { bookingId: id, releasedAt: null },
      });
      if (remaining === 0 && b.status === BookingStatus.ASSIGNED)
        await applyStatus(
          tx,
          b,
          BookingStatus.CONFIRMED,
          this.actor(ctx),
          'All staff unassigned',
        );
    });
    await this.audit.log(ctx, {
      action: 'booking.staff_unassigned',
      entityType: 'Booking',
      entityId: id,
      metadata: { assignmentId },
    });
    return this.getAdmin(id, user);
  }

  async addNote(id: string, body: string, user: AuthUser, ctx: RequestContext) {
    await this.mustGet(id);
    const note = await this.prisma.bookingNote.create({
      data: { bookingId: id, authorId: user.id, body },
      include: {
        author: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    await this.audit.log(ctx, {
      action: 'booking.note_added',
      entityType: 'Booking',
      entityId: id,
    });
    return note;
  }

  async history(id: string) {
    await this.mustGet(id);
    return this.prisma.bookingStatusHistory.findMany({
      where: { bookingId: id },
      orderBy: { createdAt: 'asc' },
    });
  }
}

export { TERMINAL };
export type { Service };
