import { computeSlots, mergeWindows, type SlotInput } from './slot-engine.js';

const base: SlotInput = {
  date: '2026-12-21', timezone: 'Africa/Lagos',
  windows: [{ start: '08:00', end: '16:00' }], blockedWindows: [],
  durationMinutes: 120, bufferMinutes: 30, capacity: 1, occupied: [],
  now: new Date('2026-12-13T09:00:00Z'), minNoticeHours: 24, maxAdvanceDays: 90,
};

describe('computeSlots', () => {
  it('generates back-to-back slots inside the window, converting Lagos time to UTC', () => {
    const slots = computeSlots(base);
    expect(slots.map((s) => s.localStart)).toEqual(['08:00', '10:00', '12:00', '14:00']);
    expect(slots[0].start).toBe('2026-12-21T07:00:00.000Z'); // Lagos is UTC+1
    expect(slots.every((s) => s.available)).toBe(true);
  });

  it('does not offer a slot that would overrun the closing time', () => {
    const slots = computeSlots({ ...base, windows: [{ start: '08:00', end: '15:00' }] });
    expect(slots.map((s) => s.localStart)).toEqual(['08:00', '10:00', '12:00']);
  });

  it('marks a slot booked when an existing booking (plus its buffer) overlaps it', () => {
    const occupied = [{ start: new Date('2026-12-21T09:00:00Z'), end: new Date('2026-12-21T11:30:00Z') }]; // 10:00–12:30 local
    const byStart = Object.fromEntries(computeSlots({ ...base, occupied }).map((s) => [s.localStart, s]));
    expect(byStart['10:00'].available).toBe(false);
    expect(byStart['10:00'].reason).toBe('booked');
    expect(byStart['12:00'].available).toBe(false); // starts inside the 30-min buffer
    expect(byStart['08:00'].available).toBe(false); // its own buffer would run into the 10:00 booking
    expect(byStart['14:00'].available).toBe(true);
  });

  it('respects capacity greater than one', () => {
    const occ = { start: new Date('2026-12-21T09:00:00Z'), end: new Date('2026-12-21T11:30:00Z') };
    const slot = (cap: number, n: number) => computeSlots({ ...base, capacity: cap, occupied: Array(n).fill(occ) }).find((s) => s.localStart === '10:00')!;
    expect(slot(2, 1)).toMatchObject({ available: true, remaining: 1 });
    expect(slot(2, 2)).toMatchObject({ available: false, remaining: 0 });
  });

  it('enforces minimum notice and maximum advance', () => {
    const soon = computeSlots({ ...base, now: new Date('2026-12-20T20:00:00Z'), minNoticeHours: 24 });
    expect(soon.find((s) => s.localStart === '08:00')).toMatchObject({ available: false, reason: 'too_soon' });
    const far = computeSlots({ ...base, maxAdvanceDays: 3 });
    expect(far.every((s) => s.reason === 'too_far')).toBe(true);
  });

  it('removes slots overlapping partial-day blocks', () => {
    const slots = computeSlots({ ...base, blockedWindows: [{ start: '11:00', end: '12:30' }] });
    const by = Object.fromEntries(slots.map((s) => [s.localStart, s.reason ?? 'ok']));
    expect(by).toEqual({ '08:00': 'ok', '10:00': 'blocked', '12:00': 'blocked', '14:00': 'ok' });
  });

  it('does not duplicate slots when windows overlap', () => {
    const slots = computeSlots({ ...base, windows: [{ start: '08:00', end: '12:00' }, { start: '08:00', end: '16:00' }] });
    expect(slots.map((s) => s.localStart)).toEqual(['08:00', '10:00', '12:00', '14:00']);
  });
});

describe('mergeWindows', () => {
  it('merges overlapping and adjacent windows and drops empty ones', () => {
    expect(mergeWindows([{ start: '13:00', end: '17:00' }, { start: '08:00', end: '12:00' }, { start: '12:00', end: '14:00' }, { start: '18:00', end: '18:00' }]))
      .toEqual([{ start: '08:00', end: '17:00' }]);
  });
});
