/**
 * Timezone helpers. The business operates in a single IANA timezone
 * (default Africa/Lagos, UTC+1, no DST) while timestamps are stored in UTC.
 * Implemented with Intl so no date library is needed.
 */

export function tzOffsetMinutes(at: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const part of dtf.formatToParts(at))
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** Convert a wall-clock date + "HH:mm" in `timeZone` to a UTC Date. */
export function zonedTimeToUtc(
  date: string,
  time: string,
  timeZone: string,
): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ts = guess - tzOffsetMinutes(new Date(guess), timeZone) * 60000;
  // Re-check once in case the offset differed at the corrected instant (DST zones).
  const second = guess - tzOffsetMinutes(new Date(ts), timeZone) * 60000;
  if (second !== ts) ts = second;
  return new Date(ts);
}

export function utcToZoned(
  at: Date,
  timeZone: string,
): { date: string; time: string; dayOfWeek: number } {
  const offset = tzOffsetMinutes(at, timeZone);
  const shifted = new Date(at.getTime() + offset * 60000);
  const iso = shifted.toISOString();
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
    dayOfWeek: shifted.getUTCDay(),
  };
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDateString(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function dayOfWeekOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function timeOfMinutes(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** First day of the month containing `date`, and the first day of the next month. */
export function monthBounds(date: string): { from: string; to: string } {
  const [y, m] = date.split('-').map(Number);
  const from = `${y}-${String(m).padStart(2, '0')}-01`;
  const next =
    m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from, to: next };
}

/** Monday-start week containing `date`. `to` is exclusive (next Monday). */
export function weekBounds(date: string): { from: string; to: string } {
  const dow = dayOfWeekOf(date); // 0 = Sun
  const diffToMonday = (dow + 6) % 7;
  const from = addDays(date, -diffToMonday);
  return { from, to: addDays(from, 7) };
}
