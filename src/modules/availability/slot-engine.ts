import {
  minutesOf,
  timeOfMinutes,
  zonedTimeToUtc,
} from '../../common/utils/time.js';

export interface Window {
  start: string; // "HH:mm"
  end: string;
}

export interface Interval {
  start: Date;
  end: Date;
}

export interface SlotInput {
  date: string; // YYYY-MM-DD in the business timezone
  timezone: string;
  windows: Window[]; // open windows for that day
  /** Partial-day blocks (holidays with hours, staff meetings…) in business-local "HH:mm". */
  blockedWindows: Window[];
  durationMinutes: number;
  bufferMinutes: number;
  stepMinutes?: number; // defaults to durationMinutes
  capacity: number;
  /** Existing bookings for the service, as the intervals they occupy INCLUDING their buffer. */
  occupied: Interval[];
  now: Date;
  minNoticeHours: number;
  maxAdvanceDays: number;
}

export type SlotReason = 'booked' | 'too_soon' | 'blocked' | 'too_far';

export interface Slot {
  start: string; // ISO UTC
  end: string; // ISO UTC (end of the service itself, without buffer)
  localStart: string; // HH:mm in business timezone
  localEnd: string;
  available: boolean;
  remaining: number; // free capacity (0 when unavailable)
  reason?: SlotReason;
}

const overlaps = (a: Interval, b: Interval) =>
  a.start < b.end && b.start < a.end;

/**
 * Pure slot computation — no I/O, fully unit-tested.
 * A slot occupies [start, start + duration + buffer). It is bookable when fewer than `capacity`
 * existing intervals overlap it, it is not inside a blocked window, and it respects lead-time limits.
 */
export function computeSlots(input: SlotInput): Slot[] {
  const { date, timezone, durationMinutes, bufferMinutes, capacity } = input;
  const step = input.stepMinutes ?? durationMinutes;
  const slots: Slot[] = [];
  const earliest = new Date(
    input.now.getTime() + input.minNoticeHours * 3_600_000,
  );
  const latest = new Date(
    input.now.getTime() + input.maxAdvanceDays * 86_400_000,
  );
  const blocked = input.blockedWindows.map((w) => ({
    s: minutesOf(w.start),
    e: minutesOf(w.end),
  }));

  const seen = new Set<number>();
  for (const w of [...input.windows].sort(
    (a, b) => minutesOf(a.start) - minutesOf(b.start),
  )) {
    const ws = minutesOf(w.start);
    const we = minutesOf(w.end);
    for (let t = ws; t + durationMinutes <= we; t += step) {
      if (seen.has(t)) continue; // overlapping windows must not duplicate slots
      seen.add(t);
      const start = zonedTimeToUtc(date, timeOfMinutes(t), timezone);
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      const holds: Interval = {
        start,
        end: new Date(end.getTime() + bufferMinutes * 60_000),
      };

      let reason: SlotReason | undefined;
      let remaining = 0;
      if (start > latest) reason = 'too_far';
      else if (start < earliest) reason = 'too_soon';
      else if (blocked.some((b) => t < b.e && b.s < t + durationMinutes))
        reason = 'blocked';
      else {
        const used = input.occupied.filter((o) => overlaps(o, holds)).length;
        remaining = Math.max(0, capacity - used);
        if (remaining === 0) reason = 'booked';
      }
      slots.push({
        start: start.toISOString(),
        end: end.toISOString(),
        localStart: timeOfMinutes(t),
        localEnd: timeOfMinutes(t + durationMinutes),
        available: !reason,
        remaining,
        ...(reason ? { reason } : {}),
      });
    }
  }
  return slots.sort((a, b) => a.start.localeCompare(b.start));
}

/** Merge overlapping/adjacent windows (e.g. duplicate admin rules) into a clean set. */
export function mergeWindows(windows: Window[]): Window[] {
  const sorted = windows
    .map((w) => ({ s: minutesOf(w.start), e: minutesOf(w.end) }))
    .filter((w) => w.e > w.s)
    .sort((a, b) => a.s - b.s);
  const out: { s: number; e: number }[] = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.s <= last.e) last.e = Math.max(last.e, w.e);
    else out.push({ ...w });
  }
  return out.map((w) => ({
    start: timeOfMinutes(w.s),
    end: timeOfMinutes(w.e),
  }));
}
