import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  NotificationChannel,
  NotificationStatus,
  NotificationType,
} from '../../generated/prisma/client.js';
import type { Env } from '../../config/env.validation.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { EmailService } from '../email/email.service.js';
import { WhatsAppService } from '../whatsapp/whatsapp.service.js';
import { render, type TemplateContext } from './templates.js';

type Channel = 'email' | 'whatsapp';

/** Which channels each notification goes out on (matches the business requirements). */
export const CHANNEL_POLICY: Record<NotificationType, Channel[]> = {
  BOOKING_RECEIVED: ['email', 'whatsapp'],
  PRODUCT_ORDER_RECEIVED: ['email'],
  PRODUCT_ORDER_QUOTED: ['email'],
  BOOKING_APPROVED: ['email'],
  BOOKING_REJECTED: ['email'],
  BOOKING_CONFIRMED: ['whatsapp'],
  PAYMENT_REQUEST: ['email', 'whatsapp'],
  PAYMENT_CONFIRMATION: ['email', 'whatsapp'],
  BOOKING_RESCHEDULED: ['email'],
  BOOKING_REMINDER: ['email', 'whatsapp'],
  BOOKING_COMPLETED: ['email'],
  BOOKING_CANCELLED: ['email'],
  PASSWORD_RESET: ['email'],
  ENQUIRY_RECEIVED: ['email'],
};

export interface BookingNotifyOptions {
  amountKobo?: number;
  reason?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
    private readonly whatsapp: WhatsAppService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private get frontendUrl(): string {
    return this.config
      .get('FRONTEND_URL', { infer: true })
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
  }

  /** Notify the customer about a booking event. Never throws — failures are recorded on the Notification row. */
  async notifyBooking(
    type: NotificationType,
    bookingId: string,
    opts: BookingNotifyOptions = {},
  ): Promise<void> {
    try {
      const booking = await this.prisma.booking.findUnique({
        where: { id: bookingId },
        include: { service: true },
      });
      if (!booking) return;
      const s = await this.settings.get();
      const schedule = booking.scheduledStart
        ? new Intl.DateTimeFormat('en-NG', {
            timeZone: s.timezone,
            dateStyle: 'full',
            timeStyle: 'short',
          }).format(booking.scheduledStart)
        : undefined;
      const balance =
        booking.quotedAmountKobo !== null
          ? Math.max(0, booking.quotedAmountKobo - booking.amountPaidKobo)
          : undefined;
      const ctx: TemplateContext = {
        brand: s.brandName,
        business: s.businessName,
        tagline: s.tagline,
        customerName: booking.contactName,
        reference: booking.reference,
        serviceName: booking.service.name,
        schedule,
        trackUrl: `${this.frontendUrl}/booking/confirmation?reference=${encodeURIComponent(booking.reference)}`,
        amountKobo: opts.amountKobo ?? booking.quotedAmountKobo ?? undefined,
        balanceKobo:
          type === 'PAYMENT_REQUEST'
            ? (booking.quotedAmountKobo ?? undefined)
            : balance,
        reason: opts.reason,
        phones: s.phones,
      };
      const rendered = render(type, ctx);
      const channels = CHANNEL_POLICY[type];
      const base = {
        type,
        bookingId: booking.id,
        customerId: booking.customerId,
      };

      if (channels.includes('email') && booking.contactEmail) {
        await this.deliver({
          ...base,
          channel: NotificationChannel.EMAIL,
          recipient: booking.contactEmail,
          subject: rendered.subject,
          body: rendered.text,
          html: rendered.html,
        });
      }
      if (channels.includes('whatsapp') && booking.contactPhone) {
        await this.deliver({
          ...base,
          channel: NotificationChannel.WHATSAPP,
          recipient: booking.contactPhone,
          body: rendered.text,
          params: rendered.whatsappParams,
        });
      }
    } catch (err) {
      this.logger.error(
        `notifyBooking(${type}, ${bookingId}) failed: ${(err as Error).message}`,
      );
    }
  }

  async sendPasswordReset(
    user: { id: string; email: string; firstName: string; role: string },
    token: string,
  ): Promise<void> {
    try {
      const s = await this.settings.get();
      const area = user.role === 'CUSTOMER' ? 'account' : 'admin';
      const resetUrl = `${this.frontendUrl}/${area}/reset-password?token=${encodeURIComponent(token)}`;
      const rendered = render(NotificationType.PASSWORD_RESET, {
        brand: s.brandName,
        business: s.businessName,
        tagline: s.tagline,
        customerName: user.firstName,
        reference: '',
        serviceName: '',
        trackUrl: '',
        resetUrl,
        phones: s.phones,
      });
      await this.deliver({
        type: NotificationType.PASSWORD_RESET,
        channel: NotificationChannel.EMAIL,
        recipient: user.email,
        subject: rendered.subject,
        body: rendered.text.replace(resetUrl, '[reset link sent by email]'),
        html: rendered.html,
        sendBody: rendered.text,
      });
    } catch (err) {
      this.logger.error(`sendPasswordReset failed: ${(err as Error).message}`);
    }
  }

  async sendEnquiryReceived(enquiry: {
    id: string;
    name: string;
    email: string | null;
  }): Promise<void> {
    if (!enquiry.email) return;
    try {
      const s = await this.settings.get();
      const rendered = render(NotificationType.ENQUIRY_RECEIVED, {
        brand: s.brandName,
        business: s.businessName,
        tagline: s.tagline,
        customerName: enquiry.name,
        reference: '',
        serviceName: '',
        trackUrl: '',
        phones: s.phones,
      });
      await this.deliver({
        type: NotificationType.ENQUIRY_RECEIVED,
        channel: NotificationChannel.EMAIL,
        recipient: enquiry.email,
        subject: rendered.subject,
        body: rendered.text,
        html: rendered.html,
      });
    } catch (err) {
      this.logger.error(
        `sendEnquiryReceived failed: ${(err as Error).message}`,
      );
    }
  }

  async notifyProductOrderReceived(order: {
    id: string;
    reference: string;
    customerId: string;
    contactName: string;
    contactEmail: string | null;
  }): Promise<void> {
    if (!order.contactEmail) return;
    try {
      const s = await this.settings.get();
      const trackUrl = `${this.frontendUrl}/product-orders/track`;
      const rendered = render(NotificationType.PRODUCT_ORDER_RECEIVED, {
        brand: s.brandName,
        business: s.businessName,
        tagline: s.tagline,
        customerName: order.contactName,
        reference: order.reference,
        serviceName: 'Cleaning products',
        trackUrl,
        phones: s.phones,
      });
      await this.deliver({
        type: NotificationType.PRODUCT_ORDER_RECEIVED,
        channel: NotificationChannel.EMAIL,
        recipient: order.contactEmail,
        subject: rendered.subject,
        body: rendered.text,
        html: rendered.html,
        productOrderId: order.id,
        customerId: order.customerId,
      });
    } catch (err) {
      this.logger.error(
        `notifyProductOrderReceived(${order.id}) failed: ${(err as Error).message}`,
      );
    }
  }

  async notifyProductOrderQuoted(order: {
    id: string;
    reference: string;
    customerId: string;
    contactName: string;
    contactEmail: string | null;
    quotedAmountKobo: number;
  }): Promise<void> {
    if (!order.contactEmail) return;
    try {
      const s = await this.settings.get();
      const rendered = render(NotificationType.PRODUCT_ORDER_QUOTED, {
        brand: s.brandName,
        business: s.businessName,
        tagline: s.tagline,
        customerName: order.contactName,
        reference: order.reference,
        serviceName: 'Cleaning products',
        trackUrl: `${this.frontendUrl}/product-orders/track`,
        amountKobo: order.quotedAmountKobo,
        phones: s.phones,
      });
      await this.deliver({
        type: NotificationType.PRODUCT_ORDER_QUOTED,
        channel: NotificationChannel.EMAIL,
        recipient: order.contactEmail,
        subject: rendered.subject,
        body: rendered.text,
        html: rendered.html,
        productOrderId: order.id,
        customerId: order.customerId,
      });
    } catch (err) {
      this.logger.error(
        `notifyProductOrderQuoted(${order.id}) failed: ${(err as Error).message}`,
      );
    }
  }

  /** Re-attempt a FAILED or SKIPPED notification (e.g. after configuring a provider). */
  async retry(id: string) {
    const n = await this.prisma.notification.findUniqueOrThrow({
      where: { id },
    });
    if (n.status === NotificationStatus.SENT) return n;
    if (n.type === NotificationType.PASSWORD_RESET)
      throw new BadRequestException(
        'Password reset messages cannot be retried — request a new reset link',
      );
    const result = await this.dispatch(
      n.channel,
      n.recipient,
      n.subject ?? '',
      n.body,
      n.body.replace(/\n/g, '<br>'),
    );
    return this.prisma.notification.update({
      where: { id },
      data: {
        status: result.status,
        provider: result.provider,
        providerMessageId: result.providerMessageId,
        error: result.error ?? null,
        sentAt: result.status === 'SENT' ? new Date() : null,
      },
    });
  }

  private async deliver(p: {
    type: NotificationType;
    channel: NotificationChannel;
    recipient: string;
    subject?: string;
    body: string;
    html?: string;
    bookingId?: string;
    productOrderId?: string;
    customerId?: string;
    params?: string[];
    sendBody?: string;
  }) {
    const row = await this.prisma.notification.create({
      data: {
        type: p.type,
        channel: p.channel,
        recipient: p.recipient,
        subject: p.subject,
        body: p.body,
        bookingId: p.bookingId,
        productOrderId: p.productOrderId,
        customerId: p.customerId,
        status: NotificationStatus.QUEUED,
      },
    });
    const result = await this.dispatch(
      p.channel,
      p.recipient,
      p.subject ?? '',
      p.sendBody ?? p.body,
      p.html,
      p.type,
      p.params,
    );
    await this.prisma.notification.update({
      where: { id: row.id },
      data: {
        status: result.status,
        provider: result.provider,
        providerMessageId: result.providerMessageId,
        error: result.error ?? null,
        sentAt: result.status === 'SENT' ? new Date() : null,
      },
    });
  }

  private dispatch(
    channel: NotificationChannel,
    to: string,
    subject: string,
    text: string,
    html?: string,
    type?: NotificationType,
    params?: string[],
  ) {
    if (channel === NotificationChannel.EMAIL)
      return this.email.send({
        to,
        subject,
        text,
        html: html ?? text.replace(/\n/g, '<br>'),
      });
    const useTemplates =
      this.config.get('WHATSAPP_USE_TEMPLATES', { infer: true }) === 'true';
    const template =
      useTemplates && type && params
        ? {
            name: type.toLowerCase(),
            language:
              this.config.get('WHATSAPP_TEMPLATE_LANGUAGE', { infer: true }) ??
              'en',
            params,
          }
        : undefined;
    return this.whatsapp.send(to, text, template);
  }
}
