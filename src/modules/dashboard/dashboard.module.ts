import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BookingStatus, PaymentStatus } from '../../generated/prisma/client.js';
import { Roles } from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import { addDays, zonedTimeToUtc } from '../../common/utils/time.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

@ApiTags('Dashboard')
@ApiBearerAuth()
@Roles(...MANAGEMENT_ROLES)
@Controller('admin/dashboard')
class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  @Get('stats')
  @ApiOperation({
    summary:
      'Booking counts, revenue from verified payments, today/upcoming workload, recent bookings',
  })
  async stats(@Query('days') daysParam?: string) {
    const days = Math.min(Math.max(Number(daysParam) || 30, 1), 365);
    const s = await this.settings.get();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: s.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const dayStart = zonedTimeToUtc(today, '00:00', s.timezone);
    const dayEnd = zonedTimeToUtc(addDays(today, 1), '00:00', s.timezone);
    const weekEnd = zonedTimeToUtc(addDays(today, 8), '00:00', s.timezone);
    const since = new Date(Date.now() - days * 86_400_000);
    const paidStatuses = [
      PaymentStatus.SUCCESS,
      PaymentStatus.PARTIALLY_REFUNDED,
      PaymentStatus.REFUNDED,
    ];

    const [
      byStatus,
      total,
      revenue,
      refunded,
      todayCount,
      upcoming,
      recent,
      pendingEnquiries,
      recentPayments,
      awaitingPayment,
    ] = await Promise.all([
      this.prisma.booking.groupBy({
        by: ['status'],
        where: { legacyProductOrder: false },
        _count: { _all: true },
      }),
      this.prisma.booking.count({ where: { legacyProductOrder: false } }),
      this.prisma.payment.aggregate({
        where: { status: { in: paidStatuses } },
        _sum: { amountKobo: true },
      }),
      this.prisma.payment.aggregate({ _sum: { amountRefundedKobo: true } }),
      this.prisma.booking.count({
        where: {
          legacyProductOrder: false,
          scheduledStart: { gte: dayStart, lt: dayEnd },
          status: { notIn: [BookingStatus.CANCELLED, BookingStatus.REJECTED] },
        },
      }),
      this.prisma.booking.count({
        where: {
          legacyProductOrder: false,
          scheduledStart: { gte: dayEnd, lt: weekEnd },
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.ASSIGNED] },
        },
      }),
      this.prisma.booking.findMany({
        where: { legacyProductOrder: false },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          reference: true,
          status: true,
          contactName: true,
          scheduledStart: true,
          createdAt: true,
          quotedAmountKobo: true,
          service: { select: { name: true } },
        },
      }),
      this.prisma.enquiry.count({ where: { status: 'NEW' } }),
      this.prisma.payment.findMany({
        where: { status: { in: paidStatuses }, paidAt: { gte: since } },
        select: { amountKobo: true, paidAt: true },
      }),
      this.prisma.booking.count({
        where: {
          legacyProductOrder: false,
          status: BookingStatus.AWAITING_PAYMENT,
        },
      }),
    ]);

    const counts = Object.fromEntries(
      Object.values(BookingStatus).map((st) => [st, 0]),
    ) as Record<BookingStatus, number>;
    for (const g of byStatus) counts[g.status] = g._count._all;

    const byDay = new Map<string, number>();
    for (const p of recentPayments) {
      const d = new Intl.DateTimeFormat('en-CA', {
        timeZone: s.timezone,
      }).format(p.paidAt!);
      byDay.set(d, (byDay.get(d) ?? 0) + p.amountKobo);
    }
    const gross = revenue._sum.amountKobo ?? 0;
    const refundedKobo = refunded._sum.amountRefundedKobo ?? 0;
    return {
      currency: 'NGN',
      bookings: {
        total,
        pending: counts.PENDING,
        underReview: counts.UNDER_REVIEW,
        awaitingQuote: counts.AWAITING_QUOTE,
        awaitingPayment,
        confirmed: counts.CONFIRMED,
        assigned: counts.ASSIGNED,
        inProgress: counts.IN_PROGRESS,
        completed: counts.COMPLETED,
        cancelled: counts.CANCELLED,
        rejected: counts.REJECTED,
        byStatus: counts,
      },
      revenue: {
        grossKobo: gross,
        refundedKobo,
        netKobo: gross - refundedKobo,
        basis: 'verified payments only',
      },
      revenueByDay: [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, amountKobo]) => ({ date, amountKobo })),
      workload: { todayBookings: todayCount, next7DaysConfirmed: upcoming },
      newEnquiries: pendingEnquiries,
      recentBookings: recent,
      rangeDays: days,
    };
  }
}

@Module({ controllers: [DashboardController] })
export class DashboardModule {}
