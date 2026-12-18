import { NotificationType } from '../../generated/prisma/client.js';
import { render, type TemplateContext } from './templates.js';
import { CHANNEL_POLICY } from './notifications.service.js';

const ctx: TemplateContext = {
  brand: 'Broomz Helpers',
  business: 'Broomz Empire Limited',
  tagline: 'Protecting Spaces. Protecting Lives.',
  customerName: 'Ada <script>',
  reference: 'BH-261221-ABCDE',
  serviceName: 'Fumigation',
  schedule: 'Monday, 21 December 2026 at 08:00',
  trackUrl:
    'https://example.com/booking/confirmation?reference=BH-261221-ABCDE',
  amountKobo: 3000000,
  balanceKobo: 10000000,
  phones: ['+2349073158159'],
};

describe('notification templates', () => {
  it('renders every notification type with a subject, text and html', () => {
    for (const t of Object.values(NotificationType)) {
      const r = render(t, {
        ...ctx,
        resetUrl: 'https://example.com/reset?token=abc',
        reason: 'Fully booked',
      });
      expect(r.subject.length).toBeGreaterThan(3);
      expect(r.text).toContain('Broomz Helpers');
      expect(r.html).toContain('<html');
    }
  });
  it('escapes customer-controlled values in HTML', () => {
    expect(render(NotificationType.BOOKING_RECEIVED, ctx).html).not.toContain(
      '<script>',
    );
  });
  it('formats amounts in naira from kobo', () => {
    expect(render(NotificationType.PAYMENT_REQUEST, ctx).text).toContain(
      '₦30,000.00',
    );
  });
  it('includes the proposed amount in the product-order quote notification', () => {
    const notification = render(NotificationType.PRODUCT_ORDER_QUOTED, ctx);
    expect(notification.text).toContain('₦30,000.00');
    expect(notification.text).toContain('Review your request:');
  });
  it('routes channels exactly as the brief requires', () => {
    const wa = Object.entries(CHANNEL_POLICY)
      .filter(([, c]) => c.includes('whatsapp'))
      .map(([t]) => t)
      .sort();
    expect(wa).toEqual([
      'BOOKING_CONFIRMED',
      'BOOKING_RECEIVED',
      'BOOKING_REMINDER',
      'PAYMENT_CONFIRMATION',
      'PAYMENT_REQUEST',
    ]);
    for (const t of [
      'BOOKING_RECEIVED',
      'BOOKING_APPROVED',
      'BOOKING_REJECTED',
      'PAYMENT_REQUEST',
      'PAYMENT_CONFIRMATION',
      'BOOKING_RESCHEDULED',
      'BOOKING_REMINDER',
      'BOOKING_COMPLETED',
    ] as const) {
      expect(CHANNEL_POLICY[t]).toContain('email');
    }
  });
});
