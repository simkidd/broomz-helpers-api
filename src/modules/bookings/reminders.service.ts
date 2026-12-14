import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingStatus, NotificationType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async scheduled() {
    if (process.env.NODE_ENV === 'test') return;
    await this.sendDueReminders();
  }

  /**
   * Sends one reminder per booking inside the reminder window. The reminder is "claimed" with a conditional
   * UPDATE, so running several API instances never sends duplicates.
   */
  async sendDueReminders(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const s = await this.settings.get();
      const horizon = new Date(now.getTime() + s.reminderHoursBefore * 3_600_000);
      const due = await this.prisma.booking.findMany({
        where: { status: { in: [BookingStatus.CONFIRMED, BookingStatus.ASSIGNED] }, reminderSentAt: null, scheduledStart: { gt: now, lte: horizon } },
        select: { id: true },
        take: 200,
      });
      let sent = 0;
      for (const { id } of due) {
        const claim = await this.prisma.booking.updateMany({ where: { id, reminderSentAt: null }, data: { reminderSentAt: now } });
        if (claim.count === 1) {
          await this.notifications.notifyBooking(NotificationType.BOOKING_REMINDER, id);
          sent++;
        }
      }
      if (sent) this.logger.log(`Sent ${sent} booking reminder(s)`);
      return sent;
    } catch (err) {
      this.logger.error(`Reminder run failed: ${(err as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
