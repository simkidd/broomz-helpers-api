import { BookingStatus as S, PaymentType } from '../../generated/prisma/client.js';
import { assertTransition, paymentOptions, TRANSITIONS } from './booking-state.js';

describe('booking status machine', () => {
  it('allows the intended lifecycle', () => {
    expect(() => assertTransition(S.PENDING, S.UNDER_REVIEW)).not.toThrow();
    expect(() => assertTransition(S.AWAITING_PAYMENT, S.CONFIRMED)).not.toThrow();
    expect(() => assertTransition(S.CONFIRMED, S.ASSIGNED)).not.toThrow();
    expect(() => assertTransition(S.IN_PROGRESS, S.COMPLETED)).not.toThrow();
  });
  it('blocks illegal jumps and leaving terminal states', () => {
    expect(() => assertTransition(S.PENDING, S.COMPLETED)).toThrow();
    expect(() => assertTransition(S.AWAITING_PAYMENT, S.IN_PROGRESS)).toThrow();
    for (const t of [S.COMPLETED, S.CANCELLED, S.REJECTED]) expect(TRANSITIONS[t]).toEqual([]);
  });
});

describe('paymentOptions', () => {
  const b = (o: object) => ({ status: S.AWAITING_PAYMENT, quotedAmountKobo: 100000, depositRequiredKobo: 30000, amountPaidKobo: 0, ...o }) as Parameters<typeof paymentOptions>[0];
  it('offers deposit or full when a deposit is required', () => {
    expect(paymentOptions(b({}))).toEqual([{ type: PaymentType.DEPOSIT, amountKobo: 30000 }, { type: PaymentType.FULL, amountKobo: 100000 }]);
  });
  it('offers only full when no deposit is set or deposit equals the total', () => {
    expect(paymentOptions(b({ depositRequiredKobo: null }))).toEqual([{ type: PaymentType.FULL, amountKobo: 100000 }]);
    expect(paymentOptions(b({ depositRequiredKobo: 100000 }))).toEqual([{ type: PaymentType.FULL, amountKobo: 100000 }]);
  });
  it('offers the remaining balance after a deposit and nothing when settled', () => {
    expect(paymentOptions(b({ status: S.CONFIRMED, amountPaidKobo: 30000 }))).toEqual([{ type: PaymentType.BALANCE, amountKobo: 70000 }]);
    expect(paymentOptions(b({ status: S.CONFIRMED, amountPaidKobo: 100000 }))).toEqual([]);
  });
  it('never offers payment for an unquoted or non-payable booking', () => {
    expect(paymentOptions(b({ quotedAmountKobo: null }))).toEqual([]);
    expect(paymentOptions(b({ status: S.PENDING }))).toEqual([]);
    expect(paymentOptions(b({ status: S.CANCELLED }))).toEqual([]);
  });
});
