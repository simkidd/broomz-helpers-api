/**
 * Money handling rules
 * --------------------
 * All amounts are integers in kobo (1 NGN = 100 kobo). No floats anywhere in
 * the payment path. These helpers exist only for display and for converting
 * human-entered naira strings (e.g. seed files) to kobo.
 */
export const KOBO_PER_NAIRA = 100;

export function nairaToKobo(naira: string | number): number {
  const str = String(naira).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(str))
    throw new Error(`Invalid naira amount: ${naira}`);
  const [whole, frac = ''] = str.split('.');
  return Number(whole) * KOBO_PER_NAIRA + Number(frac.padEnd(2, '0'));
}

export function koboToNairaString(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(kobo));
  const whole = Math.floor(abs / KOBO_PER_NAIRA)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (abs % KOBO_PER_NAIRA).toString().padStart(2, '0');
  return `${sign}₦${whole}.${frac}`;
}

/** Percentage expressed in basis points (1% = 100 bps), rounded half-up, integer-only. */
export function percentageOf(amountKobo: number, basisPoints: number): number {
  return Math.floor((amountKobo * basisPoints + 5000) / 10000);
}
