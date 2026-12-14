import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AvailabilityScope,
  BookingStatus,
  type Booking,
  type Prisma,
  type Service,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Db } from '../../prisma/prisma.types.js';
import { SettingsService } from '../settings/settings.service.js';
import { AuditService } from '../audit-logs/audit.service.js';
import {
  addDays,
  dayOfWeekOf,
  isValidDateString,
  minutesOf,
  monthBounds,
  zonedTimeToUtc,
} from '../../common/utils/time.js';
import type { RequestContext } from '../../common/decorators/index.js';
import {
  computeSlots,
  mergeWindows,
  type Interval,
  type Slot,
  type Window,
} from './slot-engine.js';
import type {
  BlockedDatesQueryDto,
  CreateBlockedDateDto,
  ReplaceRulesDto,
} from './dto/availability.dto.js';

/** Bookings in these statuses no longer hold a slot. */
export const SLOT_RELEASING_STATUSES: BookingStatus[] = [
  BookingStatus.CANCELLED,
  BookingStatus.REJECTED,
];

export interface DaySlots {
  date: string;
  timezone: string;
  isOpen: boolean;
  closedReason?: string;
  durationMinutes: number;
  bufferMinutes: number;
  slots: Slot[];
}

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  // ───────────────────────────── slot computation ─────────────────────────────

  /** Minutes a booking of this service blocks, and the buffer that follows it. */
  async timing(
    service: Pick<
      Service,
      'slotDurationMinutes' | 'estimatedDurationMinutes' | 'bufferMinutes'
    >,
    db: Db = this.prisma,
  ) {
    const s = await this.settings.get(db);
    return {
      durationMinutes:
        service.slotDurationMinutes ??
        service.estimatedDurationMinutes ??
        s.defaultSlotMinutes,
      bufferMinutes: service.bufferMinutes ?? s.defaultBufferMinutes,
    };
  }

  /** Open windows for a service on a weekday: service rules override business rules when present. */
  private async windowsFor(
    db: Db,
    service: Service,
    dayOfWeek: number,
  ): Promise<Window[]> {
    const serviceRules = await db.availabilityRule.findMany({
      where: {
        scope: AvailabilityScope.SERVICE,
        serviceId: service.id,
        isActive: true,
      },
    });
    const rules = serviceRules.length
      ? serviceRules.filter((r) => r.dayOfWeek === dayOfWeek)
      : await db.availabilityRule.findMany({
          where: {
            scope: AvailabilityScope.BUSINESS,
            isActive: true,
            dayOfWeek,
          },
        });
    return mergeWindows(
      rules.map((r) => ({ start: r.startTime, end: r.endTime })),
    );
  }

  async blocksFor(
    db: Db,
    date: string,
    scopeFilter: Prisma.BlockedDateWhereInput,
  ) {
    return db.blockedDate.findMany({
      where: { date: new Date(`${date}T00:00:00Z`), ...scopeFilter },
    });
  }

  /**
   * All slots for one service on one date, with availability computed against existing bookings.
   * Pass a transaction client (and hold the advisory lock) to use the result for a write decision.
   */
  async getDaySlots(
    db: Db,
    service: Service,
    date: string,
    now = new Date(),
    excludeBookingId?: string,
  ): Promise<DaySlots> {
    if (!isValidDateString(date))
      throw new BadRequestException('date must be YYYY-MM-DD');
    const s = await this.settings.get(db);
    const { durationMinutes, bufferMinutes } = await this.timing(service, db);
    const base = { date, timezone: s.timezone, durationMinutes, bufferMinutes };
    const closed = (reason: string): DaySlots => ({
      ...base,
      isOpen: false,
      closedReason: reason,
      slots: [],
    });

    if (!service.requiresScheduling)
      return closed('This service does not use scheduled slots');
    const windows = await this.windowsFor(db, service, dayOfWeekOf(date));
    if (windows.length === 0) return closed('No working hours on this day');

    const blocks = await this.blocksFor(db, date, {
      OR: [
        { scope: AvailabilityScope.BUSINESS },
        { scope: AvailabilityScope.SERVICE, serviceId: service.id },
      ],
    });
    const fullDay = blocks.find((b) => !b.startTime || !b.endTime);
    if (fullDay)
      return closed(
        fullDay.reason ??
          (fullDay.isHoliday ? 'Public holiday' : 'Unavailable'),
      );

    const dayStart = zonedTimeToUtc(date, '00:00', s.timezone);
    const dayEnd = zonedTimeToUtc(addDays(date, 1), '00:00', s.timezone);
    const existing = await db.booking.findMany({
      where: {
        serviceId: service.id,
        id: excludeBookingId ? { not: excludeBookingId } : undefined,
        status: { notIn: SLOT_RELEASING_STATUSES },
        scheduledStart: { lt: dayEnd },
        blockedUntil: { gt: dayStart },
      },
      select: { scheduledStart: true, blockedUntil: true },
    });
    const occupied: Interval[] = existing.map((b) => ({
      start: b.scheduledStart!,
      end: b.blockedUntil!,
    }));

    const slots = computeSlots({
      date,
      timezone: s.timezone,
      windows,
      blockedWindows: blocks.map((b) => ({
        start: b.startTime!,
        end: b.endTime!,
      })),
      durationMinutes,
      bufferMinutes,
      capacity: service.capacity,
      occupied,
      now,
      minNoticeHours: service.minNoticeHours ?? s.minNoticeHours,
      maxAdvanceDays: service.maxAdvanceDays ?? s.maxAdvanceDays,
    });
    return { ...base, isOpen: true, slots };
  }

  /** Which days of a month have at least one bookable slot (for date pickers). */
  async getOpenDays(service: Service, month: string) {
    const { from, to } = monthBounds(`${month}-01`);
    const days: { date: string; available: boolean; availableSlots: number }[] =
      [];
    for (let d = from; d < to; d = addDays(d, 1)) {
      const day = await this.getDaySlots(this.prisma, service, d);
      const n = day.slots.filter((x) => x.available).length;
      days.push({ date: d, available: n > 0, availableSlots: n });
    }
    return { month, timezone: (await this.settings.get()).timezone, days };
  }

  /**
   * Serialises writers per service-day. Must be called inside a transaction
   * (the lock is released automatically at commit/rollback).
   */
  async lockServiceDay(
    tx: Prisma.TransactionClient,
    serviceId: string,
    date: string,
  ) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`svc:${serviceId}:${date}`}, 0))`;
  }

  async lockStaff(tx: Prisma.TransactionClient, staffProfileId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`staff:${staffProfileId}`}, 0))`;
  }

  /**
   * Resolve a requested start instant to a real, currently-free slot — or throw.
   * Must run inside the transaction that will insert/update the booking, after lockServiceDay().
   */
  async assertSlotFree(
    tx: Prisma.TransactionClient,
    service: Service,
    requestedStart: Date,
    excludeBookingId?: string,
  ) {
    const s = await this.settings.get(tx);
    const local = new Intl.DateTimeFormat('en-CA', {
      timeZone: s.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(requestedStart);
    const day = await this.getDaySlots(
      tx,
      service,
      local,
      new Date(),
      excludeBookingId,
    );
    const slot = day.slots.find(
      (x) => new Date(x.start).getTime() === requestedStart.getTime(),
    );
    if (!day.isOpen || !slot)
      throw new BadRequestException(
        'That time is not an offered slot. Please choose one from the available slots.',
      );
    if (!slot.available) {
      throw new ConflictException(
        slot.reason === 'booked'
          ? 'Sorry, that time slot has just been taken. Please pick another.'
          : `That slot cannot be booked (${slot.reason}).`,
      );
    }
    return {
      start: new Date(slot.start),
      end: new Date(slot.end),
      blockedUntil: new Date(
        new Date(slot.end).getTime() + day.bufferMinutes * 60_000,
      ),
      localDate: local,
    };
  }

  // ───────────────────────────── staff availability ─────────────────────────────

  /** Staff are available when their own rules (if any) contain the window and no block covers it. */
  async isStaffAvailable(
    db: Db,
    staffProfileId: string,
    start: Date,
    end: Date,
  ): Promise<{ ok: boolean; reason?: string }> {
    const s = await this.settings.get(db);
    const local = (d: Date) => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: s.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(d);
      const g = (t: string) => parts.find((p) => p.type === t)!.value;
      return {
        date: `${g('year')}-${g('month')}-${g('day')}`,
        time: `${g('hour')}:${g('minute')}`,
      };
    };
    const a = local(start);
    const b = local(end);
    const rules = await db.availabilityRule.findMany({
      where: { scope: AvailabilityScope.STAFF, staffProfileId, isActive: true },
    });
    if (rules.length > 0) {
      const todays = mergeWindows(
        rules
          .filter((r) => r.dayOfWeek === dayOfWeekOf(a.date))
          .map((r) => ({ start: r.startTime, end: r.endTime })),
      );
      const endMin = a.date === b.date ? minutesOf(b.time) : 24 * 60;
      const covered = todays.some(
        (w) =>
          minutesOf(w.start) <= minutesOf(a.time) && minutesOf(w.end) >= endMin,
      );
      if (!covered)
        return {
          ok: false,
          reason: 'outside the staff member’s working days/hours',
        };
    }
    const blocks = await this.blocksFor(db, a.date, {
      scope: AvailabilityScope.STAFF,
      staffProfileId,
    });
    for (const blk of blocks) {
      if (!blk.startTime || !blk.endTime)
        return {
          ok: false,
          reason: blk.reason ?? 'staff member is unavailable that day',
        };
      if (
        minutesOf(a.time) < minutesOf(blk.endTime) &&
        minutesOf(blk.startTime) <
          (a.date === b.date ? minutesOf(b.time) : 24 * 60)
      ) {
        return {
          ok: false,
          reason: blk.reason ?? 'staff member is unavailable at that time',
        };
      }
    }
    return { ok: true };
  }

  // ───────────────────────────── admin: rules & blocked dates ─────────────────────────────

  listRules(scope: AvailabilityScope, ownerId?: string) {
    return this.prisma.availabilityRule.findMany({
      where: {
        scope,
        ...(scope === 'SERVICE'
          ? { serviceId: ownerId }
          : scope === 'STAFF'
            ? { staffProfileId: ownerId }
            : {}),
      },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
  }

  async replaceRules(
    scope: AvailabilityScope,
    ownerId: string | undefined,
    dto: ReplaceRulesDto,
    ctx: RequestContext,
  ) {
    for (const r of dto.rules) {
      if (minutesOf(r.endTime) <= minutesOf(r.startTime))
        throw new BadRequestException(
          `endTime must be after startTime (${r.startTime}–${r.endTime})`,
        );
    }
    if (scope === 'SERVICE') {
      if (
        !ownerId ||
        !(await this.prisma.service.findUnique({ where: { id: ownerId } }))
      )
        throw new NotFoundException('Service not found');
    }
    if (scope === 'STAFF') {
      if (
        !ownerId ||
        !(await this.prisma.staffProfile.findUnique({ where: { id: ownerId } }))
      )
        throw new NotFoundException('Staff member not found');
    }
    const owner =
      scope === 'SERVICE'
        ? { serviceId: ownerId }
        : scope === 'STAFF'
          ? { staffProfileId: ownerId }
          : {};
    const rules = await this.prisma.$transaction(async (tx) => {
      await tx.availabilityRule.deleteMany({ where: { scope, ...owner } });
      await tx.availabilityRule.createMany({
        data: dto.rules.map((r) => ({
          scope,
          ...owner,
          dayOfWeek: r.dayOfWeek,
          startTime: r.startTime,
          endTime: r.endTime,
          isActive: r.isActive ?? true,
        })),
      });
      return tx.availabilityRule.findMany({
        where: { scope, ...owner },
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      });
    });
    await this.audit.log(ctx, {
      action: 'availability.rules_replaced',
      entityType: 'AvailabilityRule',
      entityId: ownerId ?? 'business',
      metadata: { scope, count: rules.length },
    });
    return rules;
  }

  listBlocked(q: BlockedDatesQueryDto) {
    return this.prisma.blockedDate.findMany({
      where: {
        ...(q.scope ? { scope: q.scope } : {}),
        ...(q.serviceId ? { serviceId: q.serviceId } : {}),
        ...(q.staffProfileId ? { staffProfileId: q.staffProfileId } : {}),
        ...(q.from || q.to
          ? {
              date: {
                ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}),
                ...(q.to ? { lte: new Date(`${q.to}T00:00:00Z`) } : {}),
              },
            }
          : {}),
      },
      orderBy: { date: 'asc' },
    });
  }

  async createBlocked(dto: CreateBlockedDateDto, ctx: RequestContext) {
    if (!isValidDateString(dto.date))
      throw new BadRequestException('Invalid date');
    if (!!dto.startTime !== !!dto.endTime)
      throw new BadRequestException(
        'Provide both startTime and endTime, or neither to block the whole day',
      );
    if (
      dto.startTime &&
      dto.endTime &&
      minutesOf(dto.endTime) <= minutesOf(dto.startTime)
    )
      throw new BadRequestException('endTime must be after startTime');
    if (dto.scope === 'SERVICE' && !dto.serviceId)
      throw new BadRequestException('serviceId is required for SERVICE scope');
    if (dto.scope === 'STAFF' && !dto.staffProfileId)
      throw new BadRequestException(
        'staffProfileId is required for STAFF scope',
      );
    const row = await this.prisma.blockedDate.create({
      data: {
        scope: dto.scope,
        serviceId: dto.scope === 'SERVICE' ? dto.serviceId : null,
        staffProfileId: dto.scope === 'STAFF' ? dto.staffProfileId : null,
        date: new Date(`${dto.date}T00:00:00Z`),
        startTime: dto.startTime,
        endTime: dto.endTime,
        reason: dto.reason,
        isHoliday: dto.isHoliday ?? false,
      },
    });
    await this.audit.log(ctx, {
      action: 'availability.blocked_date_created',
      entityType: 'BlockedDate',
      entityId: row.id,
      metadata: { ...dto },
    });
    return row;
  }

  async deleteBlocked(id: string, ctx: RequestContext) {
    await this.prisma.blockedDate.delete({ where: { id } });
    await this.audit.log(ctx, {
      action: 'availability.blocked_date_deleted',
      entityType: 'BlockedDate',
      entityId: id,
    });
    return { success: true };
  }
}

export type BookingWithSchedule = Pick<
  Booking,
  'scheduledStart' | 'scheduledEnd' | 'blockedUntil'
>;
