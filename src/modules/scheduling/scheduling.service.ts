import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AvailabilityScope,
  RoleName,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { AvailabilityService } from '../availability/availability.service.js';
import { mergeWindows } from '../availability/slot-engine.js';
import {
  addDays,
  dayOfWeekOf,
  isValidDateString,
  monthBounds,
  weekBounds,
  zonedTimeToUtc,
} from '../../common/utils/time.js';
import type { AuthUser } from '../../common/decorators/index.js';

export type CalendarView = 'day' | 'week' | 'month';

@Injectable()
export class SchedulingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly availability: AvailabilityService,
  ) {}

  /**
   * Calendar feed for the admin UI: bookings in range (as FullCalendar-friendly events), per-day working hours
   * and blocked dates ("availability indicators").
   */
  async calendar(
    view: CalendarView,
    date: string,
    filters: { serviceId?: string; staffProfileId?: string },
    user: AuthUser,
  ) {
    if (!isValidDateString(date))
      throw new BadRequestException('date must be YYYY-MM-DD');
    const s = await this.settings.get();
    const { from, to } =
      view === 'day'
        ? { from: date, to: addDays(date, 1) }
        : view === 'week'
          ? weekBounds(date)
          : monthBounds(date);
    const fromUtc = zonedTimeToUtc(from, '00:00', s.timezone);
    const toUtc = zonedTimeToUtc(to, '00:00', s.timezone);

    const where: Prisma.BookingWhereInput = {
      scheduledStart: { gte: fromUtc, lt: toUtc },
      status: { notIn: ['CANCELLED', 'REJECTED'] },
      ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
      ...(filters.staffProfileId
        ? {
            assignments: {
              some: {
                releasedAt: null,
                staffProfileId: filters.staffProfileId,
              },
            },
          }
        : {}),
      ...(user.role === RoleName.STAFF
        ? {
            assignments: {
              some: { releasedAt: null, staffProfile: { userId: user.id } },
            },
          }
        : {}),
    };
    const bookings = await this.prisma.booking.findMany({
      where,
      orderBy: { scheduledStart: 'asc' },
      take: 1000,
      include: {
        service: { select: { id: true, name: true, slug: true } },
        assignments: {
          where: { releasedAt: null },
          include: {
            staffProfile: {
              include: {
                user: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });

    const rules = await this.prisma.availabilityRule.findMany({
      where: { scope: AvailabilityScope.BUSINESS, isActive: true },
    });
    const blocked = await this.prisma.blockedDate.findMany({
      where: {
        date: {
          gte: new Date(`${from}T00:00:00Z`),
          lt: new Date(`${to}T00:00:00Z`),
        },
      },
      orderBy: { date: 'asc' },
    });

    const days: {
      date: string;
      isOpen: boolean;
      windows: { start: string; end: string }[];
      blocked: typeof blocked;
      bookings: number;
    }[] = [];
    for (let d = from; d < to; d = addDays(d, 1)) {
      const windows = mergeWindows(
        rules
          .filter((r) => r.dayOfWeek === dayOfWeekOf(d))
          .map((r) => ({ start: r.startTime, end: r.endTime })),
      );
      const dayBlocks = blocked.filter(
        (b) => b.date.toISOString().slice(0, 10) === d && b.scope !== 'STAFF',
      );
      const wholeDayBlocked = dayBlocks.some((b) => !b.startTime);
      const dayStart = zonedTimeToUtc(d, '00:00', s.timezone).getTime();
      const dayEnd = zonedTimeToUtc(
        addDays(d, 1),
        '00:00',
        s.timezone,
      ).getTime();
      days.push({
        date: d,
        isOpen: windows.length > 0 && !wholeDayBlocked,
        windows,
        blocked: dayBlocks,
        bookings: bookings.filter(
          (b) =>
            b.scheduledStart!.getTime() >= dayStart &&
            b.scheduledStart!.getTime() < dayEnd,
        ).length,
      });
    }

    return {
      view,
      from,
      to,
      timezone: s.timezone,
      events: bookings.map((b) => ({
        id: b.id,
        title: `${b.service.name} — ${b.contactName}`,
        start: b.scheduledStart,
        end: b.scheduledEnd,
        extendedProps: {
          reference: b.reference,
          status: b.status,
          serviceId: b.service.id,
          serviceName: b.service.name,
          customerName: b.contactName,
          contactPhone: b.contactPhone,
          address: b.addressLine,
          staff: b.assignments.map((a) => ({
            assignmentId: a.id,
            staffProfileId: a.staffProfileId,
            name: `${a.staffProfile.user.firstName} ${a.staffProfile.user.lastName}`,
          })),
        },
      })),
      days,
    };
  }

  /** Staff who could take a booking: bookable, active, working that window and with no clashing assignment. */
  async availableStaff(bookingId: string) {
    const b = await this.prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!b?.scheduledStart || !b.scheduledEnd || !b.blockedUntil)
      throw new BadRequestException('Booking has no scheduled slot');
    const staff = await this.prisma.staffProfile.findMany({
      where: { isBookable: true, user: { isActive: true } },
      include: {
        user: { select: { firstName: true, lastName: true, phone: true } },
      },
    });
    const out: {
      staffProfileId: string;
      name: string;
      phone: string | null;
      available: boolean;
      reason?: string;
    }[] = [];
    for (const sp of staff) {
      const name = `${sp.user.firstName} ${sp.user.lastName}`;
      const avail = await this.availability.isStaffAvailable(
        this.prisma,
        sp.id,
        b.scheduledStart,
        b.scheduledEnd,
      );
      if (!avail.ok) {
        out.push({
          staffProfileId: sp.id,
          name,
          phone: sp.user.phone,
          available: false,
          reason: avail.reason,
        });
        continue;
      }
      const clash = await this.prisma.bookingAssignment.findFirst({
        where: {
          staffProfileId: sp.id,
          releasedAt: null,
          bookingId: { not: bookingId },
          startsAt: { lt: b.blockedUntil },
          endsAt: { gt: b.scheduledStart },
        },
        include: { booking: { select: { reference: true } } },
      });
      out.push({
        staffProfileId: sp.id,
        name,
        phone: sp.user.phone,
        available: !clash,
        ...(clash ? { reason: `assigned to ${clash.booking.reference}` } : {}),
      });
    }
    return out;
  }
}
