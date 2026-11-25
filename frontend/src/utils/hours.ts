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
