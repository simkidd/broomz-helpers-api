import { hashPassword, randomCode, safeEqual, sha256, verifyPassword } from './crypto.js';
import { koboToNairaString, nairaToKobo, percentageOf } from './money.js';
import { normalizePhone, sanitizeText, slugify, toWhatsAppNumber } from './text.js';
import { addDays, monthBounds, utcToZoned, weekBounds, zonedTimeToUtc, isValidDateString } from './time.js';

describe('money', () => {
  it('converts naira strings to integer kobo without float error', () => {
    expect(nairaToKobo('1500')).toBe(150000);
    expect(nairaToKobo('19.99')).toBe(1999);
    expect(nairaToKobo('0.1')).toBe(10);
    expect(() => nairaToKobo('1.234')).toThrow();
    expect(() => nairaToKobo('-5')).toThrow();
  });
  it('formats kobo as naira', () => {
    expect(koboToNairaString(123456789)).toBe('₦1,234,567.89');
    expect(koboToNairaString(5)).toBe('₦0.05');
  });
  it('computes basis-point percentages with integer rounding', () => {
    expect(percentageOf(100000, 3000)).toBe(30000); // 30%
    expect(percentageOf(33333, 5000)).toBe(16667); // 50%, half-up
  });
});

describe('phone & text', () => {
  it('normalises Nigerian numbers to E.164', () => {
    expect(normalizePhone('09073158159')).toBe('+2349073158159');
    expect(normalizePhone('0903 275 1456')).toBe('+2349032751456');
    expect(normalizePhone('2349073158159')).toBe('+2349073158159');
    expect(normalizePhone('+44 7700 900123')).toBe('+447700900123');
    expect(normalizePhone('12345')).toBeNull();
    expect(toWhatsAppNumber('09073158159')).toBe('2349073158159');
  });
  it('sanitises free text', () => {
    expect(sanitizeText('  hi <script>alert(1)</script> there\u0000 ')).toBe('hi alert(1) there');
    expect(sanitizeText('<b>bold</b>')).toBe('bold');
    expect(sanitizeText('x'.repeat(50), 10)).toHaveLength(10);
  });
  it('slugifies', () => {
    expect(slugify('Interior & Exterior Design')).toBe('interior-and-exterior-design');
  });
});

describe('time (Africa/Lagos)', () => {
  it('converts between wall-clock and UTC', () => {
    expect(zonedTimeToUtc('2026-12-21', '08:00', 'Africa/Lagos').toISOString()).toBe('2026-12-21T07:00:00.000Z');
    expect(utcToZoned(new Date('2026-12-21T23:30:00Z'), 'Africa/Lagos')).toEqual({ date: '2026-12-22', time: '00:30', dayOfWeek: 2 });
  });
  it('handles DST zones too', () => {
    expect(zonedTimeToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedTimeToUtc('2026-01-01', '09:00', 'America/New_York').toISOString()).toBe('2026-01-01T14:00:00.000Z');
  });
  it('computes week/month bounds', () => {
    expect(weekBounds('2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-14' }); // Sunday belongs to the Mon–Sun week
    expect(monthBounds('2026-12-13')).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('validates dates', () => {
    expect(isValidDateString('2026-02-30')).toBe(false);
    expect(isValidDateString('2026-12-13')).toBe(true);
  });
});

describe('crypto', () => {
  it('hashes and verifies passwords (salted, constant-time)', async () => {
    const h1 = await hashPassword('Correct-Horse-9');
    const h2 = await hashPassword('Correct-Horse-9');
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('Correct-Horse-9', h1)).toBe(true);
    expect(await verifyPassword('wrong-password-1', h1)).toBe(false);
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
  it('generates unambiguous reference codes', () => {
    expect(randomCode(200)).toMatch(/^[A-HJ-NP-Z2-9]+$/);
    expect(sha256('a')).toHaveLength(64);
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
  });
});
