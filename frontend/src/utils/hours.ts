export interface Period { openMin: number; closeMin: number }
export interface DayHours { day: number; closed: boolean; periods: Period[] }
export interface SpecialDay { date: string; label: string; closed: boolean; periods: Period[] }
export interface OpenStatus {
  open: boolean;
  closesAt?: number;
  nextOpen?: { date: string; inDays: number; openMin: number } | null;
  now: { date: string; day: number; min: number };
}
export interface HoursData { timezone: string; weekly: DayHours[]; specials: SpecialDay[]; status: OpenStatus }

/** Today's date, weekday and minute in the café's time zone (same as the server's localNow). */
export function localNow(tz: string, at = new Date()): OpenStatus['now'] {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '0';
  const date = `${g('year')}-${g('month')}-${g('day')}`;
  return { date, day: new Date(date + 'T00:00:00Z').getUTCDay(), min: (+g('hour') % 24) * 60 + +g('minute') };
}

const addDays = (date: string, n: number) => {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Open/closed right now, worked out in the browser from the weekly hours and special days
 * (the same rules as the server's openStatus). Used for the build-time snapshot, whose
 * status was correct only when it was taken.
 */
export function computeStatus(h: Pick<HoursData, 'timezone' | 'weekly' | 'specials'>, at = new Date()): OpenStatus {
  const now = localNow(h.timezone, at);
  const periodsFor = (date: string): Period[] => {
    const sp = h.specials.find((s) => s.date === date);
    if (sp) return sp.closed ? [] : sp.periods;
    const w = h.weekly.find((d) => d.day === new Date(date + 'T00:00:00Z').getUTCDay());
    return !w || w.closed ? [] : w.periods;
  };
  const current = periodsFor(now.date).find((p) => now.min >= p.openMin && now.min < p.closeMin);
  if (current) return { open: true, closesAt: current.closeMin, now };
  for (let k = 0; k < 14; k++) {
    const date = addDays(now.date, k);
    const next = periodsFor(date)
      .filter((p) => k > 0 || p.openMin > now.min)
      .sort((a, b) => a.openMin - b.openMin)[0];
    if (next) return { open: false, nextOpen: { date, inDays: k, openMin: next.openMin }, now };
  }
  return { open: false, nextOpen: null, now };
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Same format as the original UI: 7am, 7:30am, 4pm. */
export const fmtMin = (m: number) => {
  const h = Math.floor(m / 60),
    mm = m % 60,
    ap = h >= 12 && h < 24 ? 'pm' : 'am',
    h12 = ((h + 11) % 12) + 1;
  return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`;
};
export const fmtPeriods = (ps: Period[]) => ps.map((p) => `${fmtMin(p.openMin)} – ${fmtMin(p.closeMin)}`).join(', ');

/** e.g. "Tue–Sun · Closed Mondays" (the original top bar text), built from the real hours. */
export function weekSummary(weekly: DayHours[]): string {
  const open = new Set(weekly.filter((d) => !d.closed && d.periods.length).map((d) => d.day));
  if (open.size === 7) return 'Open 7 days';
  if (open.size === 0) return 'Temporarily closed';
  const order = [1, 2, 3, 4, 5, 6, 0];
  // rotate so we start right after a closed day, giving runs like Tue–Sun
  const firstClosed = order.findIndex((d) => !open.has(d));
  const rot = [...order.slice(firstClosed), ...order.slice(0, firstClosed)];
  const runs: number[][] = [];
  rot.forEach((d) => {
    if (!open.has(d)) return;
    const last = runs.at(-1);
    const prev = rot[rot.indexOf(d) - 1];
    if (last && prev !== undefined && open.has(prev)) last.push(d);
    else runs.push([d]);
  });
  const runText = runs.map((r) => (r.length === 1 ? SHORT[r[0]!] : `${SHORT[r[0]!]}–${SHORT[r.at(-1)!]}`)).join(', ');
  const closed = order.filter((d) => !open.has(d)).map((d) => DAY_NAMES[d] + 's');
  return `${runText} · Closed ${closed.join(' & ')}`;
}

/** "until 4pm today" / "· opens tomorrow 7am" exactly like the original renderHours(). */
export function statusSub(st: OpenStatus): string {
  if (st.open && st.closesAt !== undefined) return `until ${fmtMin(st.closesAt)} today`;
  if (!st.nextOpen) return '';
  const k = st.nextOpen.inDays;
  const when = k === 0 ? 'today' : k === 1 ? 'tomorrow' : DAY_NAMES[new Date(st.nextOpen.date + 'T00:00:00Z').getUTCDay()];
  return `· opens ${when} ${fmtMin(st.nextOpen.openMin)}`;
}
