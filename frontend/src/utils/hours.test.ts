import { computeStatus, localNow } from './hours';
import type { DayHours } from './hours';

// Sun 8–4, Mon closed, Tue–Fri 7–4, Sat 7:30–4 (the café's seeded hours)
const weekly: DayHours[] = [
  [0, 480, 960],
  [1, null, null],
  [2, 420, 960],
  [3, 420, 960],
  [4, 420, 960],
  [5, 420, 960],
  [6, 450, 960],
].map(([day, o, c]) => ({ day: day!, closed: o === null, periods: o === null ? [] : [{ openMin: o!, closeMin: c! }] }));
const tz = 'Australia/Hobart';
const at = (iso: string) => new Date(iso);

describe('open/closed worked out in the browser', () => {
  it('reads the local time in the café time zone', () => {
    // 2026-12-08 is a Tuesday; Hobart is UTC+11 in summer
    expect(localNow(tz, at('2026-12-07T23:30:00Z'))).toEqual({ date: '2026-12-08', day: 2, min: 630 });
  });

  it('is open during hours, with closing time', () => {
    const s = computeStatus({ timezone: tz, weekly, specials: [] }, at('2026-12-07T23:30:00Z'));
    expect(s).toMatchObject({ open: true, closesAt: 960 });
  });

  it('on a closed Monday points to Tuesday morning', () => {
    const s = computeStatus({ timezone: tz, weekly, specials: [] }, at('2026-12-07T01:00:00Z')); // Mon 12pm
    expect(s).toMatchObject({ open: false, nextOpen: { date: '2026-12-08', inDays: 1, openMin: 420 } });
  });

  it('before opening today says today', () => {
    const s = computeStatus({ timezone: tz, weekly, specials: [] }, at('2026-12-07T19:00:00Z')); // Tue 6am
    expect(s).toMatchObject({ open: false, nextOpen: { date: '2026-12-08', inDays: 0, openMin: 420 } });
  });

  it('a special closed day wins over the weekly hours', () => {
    const specials = [{ date: '2026-12-08', label: 'Holiday', closed: true, periods: [] }];
    const s = computeStatus({ timezone: tz, weekly, specials }, at('2026-12-07T23:30:00Z'));
    expect(s).toMatchObject({ open: false, nextOpen: { date: '2026-12-09', inDays: 1 } });
  });
});
