import { BadRequestException } from '@nestjs/common';
import { BookingStatus, PaymentType, type Booking, type Prisma } from '../../generated/prisma/client.js';

const S = BookingStatus;

/** Allowed status transitions. Terminal states: COMPLETED, CANCELLED, REJECTED. */
export const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  PENDING: [S.UNDER_REVIEW, S.AWAITING_QUOTE, S.AWAITING_PAYMENT, S.CONFIRMED, S.REJECTED, S.CANCELLED],
  UNDER_REVIEW: [S.AWAITING_QUOTE, S.AWAITING_PAYMENT, S.CONFIRMED, S.REJECTED, S.CANCELLED],
  AWAITING_QUOTE: [S.UNDER_REVIEW, S.AWAITING_PAYMENT, S.CONFIRMED, S.REJECTED, S.CANCELLED],
  AWAITING_PAYMENT: [S.CONFIRMED, S.REJECTED, S.CANCELLED],
  CONFIRMED: [S.ASSIGNED, S.IN_PROGRESS, S.CANCELLED],
  ASSIGNED: [S.CONFIRMED, S.IN_PROGRESS, S.CANCELLED],
  IN_PROGRESS: [S.COMPLETED, S.CANCELLED],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
};

export const TERMINAL: BookingStatus[] = [S.COMPLETED, S.CANCELLED, S.REJECTED];
export const CUSTOMER_CANCELLABLE: BookingStatus[] = [S.PENDING, S.UNDER_REVIEW, S.AWAITING_QUOTE, S.AWAITING_PAYMENT, S.CONFIRMED, S.ASSIGNED];
export const RESCHEDULABLE: BookingStatus[] = [S.PENDING, S.UNDER_REVIEW, S.AWAITING_QUOTE, S.AWAITING_PAYMENT, S.CONFIRMED, S.ASSIGNED];
const PAYABLE: BookingStatus[] = [S.AWAITING_PAYMENT, S.CONFIRMED, S.ASSIGNED, S.IN_PROGRESS, S.COMPLETED];

export function assertTransition(from: BookingStatus, to: BookingStatus) {
  if (!TRANSITIONS[from].includes(to)) throw new BadRequestException(`A booking that is ${from} cannot move to ${to}`);
}

/** Apply a transition inside a transaction and write the history row. */
export async function applyStatus(
  tx: Prisma.TransactionClient,
  booking: Pick<Booking, 'id' | 'status'>,
  to: BookingStatus,
  actor: { id?: string | null; label: string },
  note?: string,
  extra: Prisma.BookingUpdateInput = {},
) {
  assertTransition(booking.status, to);
  const data: Prisma.BookingUpdateInput = { ...extra, status: to };
  if (to === S.CONFIRMED) data.confirmedAt = new Date();
  if (to === S.COMPLETED) data.completedAt = new Date();
  const updated = await tx.booking.update({ where: { id: booking.id }, data });
  await tx.bookingStatusHistory.create({
    data: { bookingId: booking.id, fromStatus: booking.status, toStatus: to, note, actorId: actor.id ?? null, actorLabel: actor.label },
  });
  return updated;
}

export interface PaymentOption {
  type: PaymentType;
  amountKobo: number;
}

/**
 * What the customer may pay right now. Amounts are always derived on the server
 * from the admin-approved quotation — never from client input.
 */
export function paymentOptions(b: Pick<Booking, 'status' | 'quotedAmountKobo' | 'depositRequiredKobo' | 'amountPaidKobo'>): PaymentOption[] {
  if (b.quotedAmountKobo === null || !PAYABLE.includes(b.status)) return [];
  const balance = b.quotedAmountKobo - b.amountPaidKobo;
  if (balance <= 0) return [];
  if (b.amountPaidKobo === 0) {
    const dep = b.depositRequiredKobo;
    if (dep && dep < b.quotedAmountKobo) return [{ type: PaymentType.DEPOSIT, amountKobo: dep }, { type: PaymentType.FULL, amountKobo: b.quotedAmountKobo }];
    return [{ type: PaymentType.FULL, amountKobo: b.quotedAmountKobo }];
  }
  return [{ type: PaymentType.BALANCE, amountKobo: balance }];
}

export function isExclusionViolation(e: unknown): boolean {
  const text = `${(e as Error)?.message ?? ''} ${JSON.stringify((e as { meta?: unknown })?.meta ?? {})} ${(e as { cause?: { message?: string; code?: string } })?.cause?.message ?? ''}`;
  return text.includes('booking_assignments_no_staff_overlap') || text.includes('23P01');
}
