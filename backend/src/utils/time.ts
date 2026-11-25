/**
 * Restaurant-local time helpers. Dates are "YYYY-MM-DD" in the restaurant's time zone and times are
 * minutes from local midnight, matching how the original UI handled Hobart time.
 */
export interface LocalNow {
  date: string;
  day: number; // 0 = Sunday
  min: number;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return { y: +g('year'), m: +g('month'), d: +g('day'), h: +g('hour') % 24, mi: +g('minute'), s: +g('second'), wd: DAYS.indexOf(g('weekday')) };
}

export function localNow(tz: string, at = new Date()): LocalNow {
  const p = parts(at, tz);
  return { date: `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`, day: p.wd, min: p.h * 60 + p.mi };
}

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const dayOfWeek = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

/** The UTC instant for a local date + minutes in `tz` (handles DST). */
export function toUtc(date: string, min: number, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const naive = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
  let guess = naive;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), tz);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    guess += naive - shown;
  }
  return new Date(guess);
}

export function fmtMin(m: number) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const ap = h >= 12 && h < 24 ? 'pm' : 'am';
  const h12 = ((h + 11) % 12) + 1;
  return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`;
}
