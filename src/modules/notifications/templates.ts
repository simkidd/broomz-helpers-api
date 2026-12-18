import { NotificationType } from '../../generated/prisma/client.js';
import { koboToNairaString } from '../../common/utils/money.js';
import { escapeHtml } from '../../common/utils/text.js';

export interface TemplateContext {
  brand: string;
  business: string;
  tagline: string;
  customerName: string;
  reference: string;
  serviceName: string;
  schedule?: string; // already formatted in business timezone
  trackUrl: string;
  amountKobo?: number;
  balanceKobo?: number;
  reason?: string;
  resetUrl?: string;
  phones: string[];
}

export interface Rendered {
  subject: string;
  text: string; // plain text body (also used for WhatsApp free-form)
  html: string;
  whatsappParams: string[]; // ordered {{1}}, {{2}}, … if an approved template is used
}

const money = (k?: number) => (k === undefined ? '' : koboToNairaString(k));

function line(label: string, value?: string) {
  return value ? `${label}: ${value}` : '';
}

function body(
  c: TemplateContext,
  type: NotificationType,
): { subject: string; intro: string; extra: string[] } {
  const ref = line('Booking reference', c.reference);
  const orderRef = line('Product order reference', c.reference);
  const svc = line('Service', c.serviceName);
  const when = line('Scheduled for', c.schedule);
  switch (type) {
    case NotificationType.PRODUCT_ORDER_RECEIVED:
      return {
        subject: `We received your product order request ${c.reference}`,
        intro: `Thank you for choosing ${c.brand}. We have received your product order request. Our team will check availability and contact you to confirm the final price and next steps. No payment has been taken.`,
        extra: [
          orderRef,
          `Track your request: ${c.trackUrl}`,
          `Call us: ${c.phones.join(' or ')}`,
        ],
      };
    case NotificationType.PRODUCT_ORDER_QUOTED:
      return {
        subject: `Your product order request ${c.reference} has been reviewed`,
        intro: `We have reviewed your product order request. Please review the proposed total below and contact us if you would like to proceed.`,
        extra: [
          orderRef,
          line('Proposed total', money(c.amountKobo)),
          `Review your request: ${c.trackUrl}`,
          `Call us: ${c.phones.join(' or ')}`,
        ],
      };
    case NotificationType.BOOKING_RECEIVED:
      return {
        subject: `We received your booking ${c.reference}`,
        intro: `Thank you for choosing ${c.brand}. We have received your booking request and our team will review it shortly.`,
        extra: [ref, svc, when, `Track your booking: ${c.trackUrl}`],
      };
    case NotificationType.BOOKING_APPROVED:
      return {
        subject: `Your booking ${c.reference} has been approved`,
        intro: `Good news — your booking has been approved.`,
        extra: [ref, svc, when, line('Quoted amount', money(c.amountKobo))],
      };
    case NotificationType.BOOKING_CONFIRMED:
      return {
        subject: `Booking ${c.reference} confirmed`,
        intro: `Your booking is confirmed.`,
        extra: [ref, svc, when, `Details: ${c.trackUrl}`],
      };
    case NotificationType.BOOKING_REJECTED:
      return {
        subject: `Update on your booking ${c.reference}`,
        intro: `Unfortunately we are unable to proceed with your booking request.`,
        extra: [
          ref,
          svc,
          line('Reason', c.reason),
          `You are welcome to contact us on ${c.phones.join(' or ')} to discuss alternatives.`,
        ],
      };
    case NotificationType.PAYMENT_REQUEST:
      return {
        subject: `Payment requested for booking ${c.reference}`,
        intro: `Your booking has been approved. To proceed, please complete the requested payment.`,
        extra: [
          ref,
          svc,
          when,
          line('Amount due now', money(c.amountKobo)),
          line('Total quoted', money(c.balanceKobo)),
          `Pay securely here: ${c.trackUrl}`,
        ],
      };
    case NotificationType.PAYMENT_CONFIRMATION:
      return {
        subject: `Payment received for booking ${c.reference}`,
        intro: `We have received and verified your payment. Thank you.`,
        extra: [
          ref,
          svc,
          line('Amount paid', money(c.amountKobo)),
          c.balanceKobo
            ? line('Outstanding balance', money(c.balanceKobo))
            : '',
          `Details: ${c.trackUrl}`,
        ],
      };
    case NotificationType.BOOKING_RESCHEDULED:
      return {
        subject: `Booking ${c.reference} has been rescheduled`,
        intro: `Your booking has been moved to a new time.`,
        extra: [
          ref,
          svc,
          when,
          c.reason ? line('Note', c.reason) : '',
          `Details: ${c.trackUrl}`,
        ],
      };
    case NotificationType.BOOKING_REMINDER:
      return {
        subject: `Reminder: your ${c.serviceName} booking is coming up`,
        intro: `This is a friendly reminder of your upcoming booking.`,
        extra: [ref, svc, when],
      };
    case NotificationType.BOOKING_COMPLETED:
      return {
        subject: `Booking ${c.reference} completed`,
        intro: `Your service has been marked as completed. Thank you for choosing ${c.brand}.`,
        extra: [
          ref,
          svc,
          c.balanceKobo
            ? line('Outstanding balance', money(c.balanceKobo))
            : '',
          `Details: ${c.trackUrl}`,
        ],
      };
    case NotificationType.BOOKING_CANCELLED:
      return {
        subject: `Booking ${c.reference} cancelled`,
        intro: `Your booking has been cancelled.`,
        extra: [ref, svc, line('Reason', c.reason)],
      };
    case NotificationType.PASSWORD_RESET:
      return {
        subject: `Reset your ${c.brand} password`,
        intro: `We received a request to reset your password. This link expires soon and can be used once.`,
        extra: [
          `Reset link: ${c.resetUrl}`,
          `If you did not request this, you can ignore this message.`,
        ],
      };
    case NotificationType.ENQUIRY_RECEIVED:
      return {
        subject: `We received your enquiry`,
        intro: `Thank you for contacting ${c.brand}. Our team will get back to you as soon as possible.`,
        extra: [`You can also reach us on ${c.phones.join(' or ')}.`],
      };
  }
}

export function render(type: NotificationType, c: TemplateContext): Rendered {
  const { subject, intro, extra } = body(c, type);
  const lines = extra.filter(Boolean);
  const text = [
    `Hello ${c.customerName},`,
    '',
    intro,
    '',
    ...lines,
    '',
    `${c.brand} — ${c.tagline}`,
    c.phones.length ? `Call: ${c.phones.join(' / ')}` : '',
  ]
    .filter((l, i, a) => !(l === '' && a[i - 1] === ''))
    .join('\n')
    .trim();

  const htmlLines = lines
    .map(
      (l) =>
        `<p style="margin:0 0 8px">${escapeHtml(l).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#102B55">$1</a>')}</p>`,
    )
    .join('');
  const html = `<!doctype html><html><body style="margin:0;background:#F7F7F5;font-family:Arial,Helvetica,sans-serif;color:#071B3B">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-top:4px solid #C69A36">
<tr><td style="background:#071B3B;color:#fff;padding:18px 24px;font-size:18px;font-weight:bold">${escapeHtml(c.brand)}</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.5">
<p style="margin:0 0 12px">Hello ${escapeHtml(c.customerName)},</p>
<p style="margin:0 0 16px">${escapeHtml(intro)}</p>${htmlLines}
</td></tr>
<tr><td style="padding:16px 24px;background:#F7F7F5;font-size:12px;color:#555">${escapeHtml(c.business)} · ${escapeHtml(c.tagline)}${c.phones.length ? `<br>Call: ${escapeHtml(c.phones.join(' / '))}` : ''}</td></tr>
</table></td></tr></table></body></html>`;

  return {
    subject,
    text,
    html,
    whatsappParams: [
      c.customerName,
      c.reference,
      c.serviceName,
      c.schedule ?? '',
      money(c.amountKobo),
    ],
  };
}
