import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Dialog, FormError, PageHead, fmtDateTime } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api, ApiError } from '../services/api';
import type { Paged } from '../types/admin';
import { DAY_NAMES, fmtMin, type DayHours, type Period, type SpecialDay } from '../utils/hours';
import { Card, SField, useAdminSettings } from './SettingsPage';

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromTime = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

function PeriodsEditor({ periods, onChange }: { periods: Period[]; onChange: (p: Period[]) => void }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {periods.map((p, k) => (
        <div key={k} className="toolbar" style={{ margin: 0 }}>
          <input type="time" aria-label="Opens" value={toTime(p.openMin)} onChange={(e) => onChange(periods.map((x, j) => (j === k ? { ...x, openMin: fromTime(e.target.value) } : x)))} />
          <span>to</span>
          <input type="time" aria-label="Closes" value={toTime(p.closeMin)} onChange={(e) => onChange(periods.map((x, j) => (j === k ? { ...x, closeMin: fromTime(e.target.value) } : x)))} />
          {periods.length > 1 && (
            <button type="button" className="btn btn-plain btn-sm" onClick={() => onChange(periods.filter((_, j) => j !== k))}>
              Remove
            </button>
          )}
        </div>
      ))}
      {periods.length < 3 && (
        <button type="button" className="btn btn-plain btn-sm" style={{ justifySelf: 'start' }} onClick={() => onChange([...periods, { openMin: 17 * 60, closeMin: 21 * 60 }])}>
          Add split shift
        </button>
      )}
    </div>
  );
}

/* ================= Opening hours ================= */
export function HoursPage() {
  return (
    <RequirePerm perm="settings.read">
      <HoursInner />
    </RequirePerm>
  );
}
function HoursInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'hours'], queryFn: () => api.get<{ weekly: DayHours[]; specials: (SpecialDay & { _id: string })[] }>('/api/admin/hours') });
  const [week, setWeek] = useState<DayHours[] | null>(null);
  useEffect(() => {
    if (q.data) setWeek([0, 1, 2, 3, 4, 5, 6].map((d) => q.data.weekly.find((w) => w.day === d) ?? { day: d, closed: true, periods: [] }).map(({ day, closed, periods }) => ({ day, closed, periods })));
  }, [q.data]);
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'hours'] });
    qc.invalidateQueries({ queryKey: ['public'] });
  };
  const save = useMutation({ mutationFn: (w: DayHours[]) => api.put('/api/admin/hours/weekly', w), onSuccess: inv });
  const [sp, setSp] = useState({ date: '', label: '', closed: true, periods: [{ openMin: 480, closeMin: 900 }] as Period[] });
  const addSp = useMutation({
    mutationFn: () => api.post('/api/admin/hours/special', sp),
    onSuccess: () => {
      inv();
      setSp({ date: '', label: '', closed: true, periods: [{ openMin: 480, closeMin: 900 }] });
    },
  });
  const delSp = useMutation({ mutationFn: (id: string) => api.del(`/api/admin/hours/special/${id}`), onSuccess: inv });
  const w = can('settings.write');
  if (!week) return <PageHead eyebrow="When you're open" title="Opening hours" />;

  return (
    <>
      <PageHead eyebrow="When you're open" title="Opening hours" />
      <p className="muted" style={{ marginBottom: 16 }}>
        These drive the "Open now" badge, the hours table, pickup times and bookable reservation times.
      </p>
      <Card title="Every week">
        <FormError error={save.error} />
        <fieldset disabled={!w} style={{ border: 0, padding: 0, margin: 0 }}>
          <table className="t">
            <tbody>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const day = week.find((x) => x.day === d)!;
                const upd = (patch: Partial<DayHours>) => setWeek(week.map((x) => (x.day === d ? { ...x, ...patch } : x)));
                return (
                  <tr key={d}>
                    <td style={{ width: 130 }}>
                      <b>{DAY_NAMES[d]}</b>
                    </td>
                    <td style={{ width: 120 }}>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={!day.closed}
                          onChange={(e) => upd({ closed: !e.target.checked, periods: e.target.checked && !day.periods.length ? [{ openMin: 420, closeMin: 960 }] : day.periods })}
                        />
                        Open
                      </label>
                    </td>
                    <td>{day.closed ? <span className="muted">Closed</span> : <PeriodsEditor periods={day.periods} onChange={(p) => upd({ periods: p })} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </fieldset>
        {w && (
          <div className="row-btns">
            {save.isSuccess && <span className="pill ok">Saved</span>}
            <button className="btn btn-red" disabled={save.isPending} onClick={() => save.mutate(week)}>
              Save weekly hours
            </button>
          </div>
        )}
      </Card>

      <Card title="Holidays & special days">
        <FormError error={addSp.error ?? delSp.error} />
        <table className="t" style={{ marginBottom: 14 }}>
          <tbody>
            {q.data?.specials.map((x) => (
              <tr key={x._id}>
                <td>
                  <b>{new Date(x.date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</b>
                </td>
                <td>{x.label}</td>
                <td>{x.closed ? 'Closed' : x.periods.map((p) => `${fmtMin(p.openMin)} – ${fmtMin(p.closeMin)}`).join(', ')}</td>
                <td>
                  {w && (
                    <button className="btn btn-plain btn-sm" onClick={() => delSp.mutate(x._id)}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {q.data?.specials.length === 0 && (
              <tr>
                <td className="muted">No special days set.</td>
              </tr>
            )}
          </tbody>
        </table>
        {w && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div className="toolbar" style={{ margin: 0 }}>
              <input type="date" aria-label="Date" value={sp.date} onChange={(e) => setSp({ ...sp, date: e.target.value })} />
              <input aria-label="Label" placeholder="e.g. Christmas Day" maxLength={80} value={sp.label} onChange={(e) => setSp({ ...sp, label: e.target.value })} />
              <label className="check">
                <input type="checkbox" checked={sp.closed} onChange={(e) => setSp({ ...sp, closed: e.target.checked })} /> Closed all day
              </label>
            </div>
            {!sp.closed && <PeriodsEditor periods={sp.periods} onChange={(p) => setSp({ ...sp, periods: p })} />}
            <div>
              <button className="btn btn-red btn-sm" disabled={!sp.date || addSp.isPending} onClick={() => addSp.mutate()}>
                Add special day
              </button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

/* ================= Reservations ================= */
interface Res {
  _id: string;
  code: string;
  contact: { name: string; phone: string; email: string };
  date: string;
  startMin: number;
  endMin: number;
  partySize: number;
  requests: string;
  staffNote: string;
  status: string;
  source: string;
  createdAt: string;
}
const NEXT: Record<string, [string, string][]> = {
  PENDING: [['CONFIRMED', 'Approve'], ['REJECTED', 'Reject']],
  CONFIRMED: [['SEATED', 'Seat'], ['NO_SHOW', 'No-show'], ['CANCELLED', 'Cancel']],
  SEATED: [['COMPLETED', 'Done']],
};
const pill = (s: string) => (s === 'CONFIRMED' || s === 'SEATED' ? 'ok' : s === 'PENDING' ? 'red' : 'off');

export function ReservationsPage() {
  return (
    <RequirePerm perm="reservations.read">
      <ResInner />
    </RequirePerm>
  );
}
function ResInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const hours = useQuery({ queryKey: ['public', 'hours'], queryFn: () => api.get<{ status: { now: { date: string } } }>('/api/public/hours') });
  const today = hours.data?.status.now.date ?? '';
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<'day' | 'upcoming'>('day');
  const [editing, setEditing] = useState<Res | 'new' | null>(null);
  useEffect(() => {
    if (today && !date) setDate(today);
  }, [today, date]);
  const list = useQuery({
    queryKey: ['admin', 'reservations', view, date, status],
    queryFn: () => api.get<Paged<Res>>(`/api/admin/reservations?limit=200${view === 'day' ? `&date=${date}` : `&from=${today}`}${status ? `&status=${status}` : ''}`),
    enabled: !!date,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const setSt = useMutation({
    mutationFn: ({ r, s }: { r: Res; s: string }) => api.patch(`/api/admin/reservations/${r._id}/status`, { status: s }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'reservations'] }),
  });
  const items = list.data?.items ?? [];
  const covers = items.filter((r) => ['PENDING', 'CONFIRMED', 'SEATED'].includes(r.status)).reduce((n, r) => n + r.partySize, 0);
  const w = can('reservations.write');

  return (
    <>
      <PageHead eyebrow={view === 'day' ? `${covers} guests booked` : 'Everything coming up'} title="Reservations">
        {w && (
          <button className="btn btn-red" onClick={() => setEditing('new')}>
            New booking
          </button>
        )}
      </PageHead>
      <SettingsHint />
      <div className="toolbar">
        <select aria-label="View" value={view} onChange={(e) => setView(e.target.value as 'day' | 'upcoming')}>
          <option value="day">One day</option>
          <option value="upcoming">All upcoming</option>
        </select>
        {view === 'day' && <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} />}
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW'].map((s) => (
            <option key={s} value={s}>
              {s.replace('_', ' ').toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      <FormError error={setSt.error} />
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>When</th>
              <th>Guest</th>
              <th>Party</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r._id}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <b>{fmtMin(r.startMin)}</b>
                  {view === 'upcoming' && <div className="muted">{r.date}</div>}
                  <div className="muted">{r.code}</div>
                </td>
                <td>
                  <b>{r.contact.name}</b>
                  <div className="muted">
                    <a href={`tel:${r.contact.phone}`}>{r.contact.phone}</a>
                    {r.contact.email && ` · ${r.contact.email}`}
                  </div>
                  {r.requests && <div>“{r.requests}”</div>}
                  {r.staffNote && <div className="muted">Note: {r.staffNote}</div>}
                </td>
                <td>{r.partySize}</td>
                <td>
                  <span className={`pill ${pill(r.status)}`}>{r.status.replace('_', ' ')}</span>
                  {r.source === 'staff' && <div className="muted">by phone</div>}
                </td>
                <td>
                  {w && (
                    <div className="actions">
                      {(NEXT[r.status] ?? []).map(([s, label]) => (
                        <button key={s} className={`btn btn-sm ${s === 'CONFIRMED' ? 'btn-red' : 'btn-plain'}`} disabled={setSt.isPending} onClick={() => setSt.mutate({ r, s })}>
                          {label}
                        </button>
                      ))}
                      {['PENDING', 'CONFIRMED', 'SEATED'].includes(r.status) && (
                        <button className="btn btn-plain btn-sm" onClick={() => setEditing(r)}>
                          Edit
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-state">
                  No bookings.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editing && <ResDialog r={editing === 'new' ? null : editing} defaultDate={date || today} onClose={() => setEditing(null)} />}
    </>
  );
}

function SettingsHint() {
  const { can } = useAuth();
  const { q } = useAdminSettings();
  const r = q.data?.reservations;
  if (!can('settings.read') || !r) return null;
  if (r.enabled && r.capacityPerSlot > 0) return null;
  return (
    <div className="form-error" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
      Online bookings are {r.enabled ? 'on but capacity is 0' : 'switched off'}. Set your seating capacity and switch them on in Settings → Reservations.
    </div>
  );
}

function ResDialog({ r, defaultDate, onClose }: { r: Res | null; defaultDate: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: r?.contact.name ?? '',
    phone: r?.contact.phone ?? '',
    email: r?.contact.email ?? '',
    date: r?.date ?? defaultDate,
    startMin: r?.startMin ?? -1,
    partySize: r?.partySize ?? 2,
    requests: r?.requests ?? '',
    staffNote: r?.staffNote ?? '',
  });
  const slots = useQuery({
    queryKey: ['admin', 'slots', f.date, f.partySize, r?._id],
    queryFn: () => api.get<{ slots: { min: number; label: string; left: number }[] }>(`/api/admin/reservations/availability?date=${f.date}&party=${f.partySize}`),
    enabled: !!f.date,
  });
  const save = useMutation({
    mutationFn: () => (r ? api.patch(`/api/admin/reservations/${r._id}`, f) : api.post('/api/admin/reservations', f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'reservations'] });
      onClose();
    },
  });
  const options = [...(slots.data?.slots ?? [])];
  if (r && !options.some((s) => s.min === r.startMin)) options.unshift({ min: r.startMin, label: `${fmtMin(r.startMin)} (current)`, left: 0 });
  const fe = save.error instanceof ApiError ? save.error.fields : undefined;
  return (
    <Dialog title={r ? `Edit ${r.code}` : 'New booking'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <FormError error={save.error} />
        <SField label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} err={fe?.name} />
        <SField label="Phone" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} err={fe?.phone} />
        <SField label="Email (optional, sends confirmation)" value={f.email} onChange={(v) => setF({ ...f, email: v })} err={fe?.email} />
        <div className="toolbar">
          <input type="date" aria-label="Date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, startMin: -1 })} />
          <input type="number" aria-label="Guests" min={1} max={200} value={f.partySize} onChange={(e) => setF({ ...f, partySize: +e.target.value })} style={{ width: 90 }} />
          <select aria-label="Time" value={f.startMin} onChange={(e) => setF({ ...f, startMin: +e.target.value })}>
            <option value={-1}>Choose time…</option>
            {options.map((s) => (
              <option key={s.min} value={s.min}>
                {s.label}
                {s.left ? ` · ${s.left} seats left` : ''}
              </option>
            ))}
          </select>
        </div>
        {slots.data?.slots.length === 0 && <p className="muted">No free times that day for this group.</p>}
        <SField label="Customer requests" value={f.requests} onChange={(v) => setF({ ...f, requests: v })} />
        <SField label="Staff note (not shown to customer)" value={f.staffNote} onChange={(v) => setF({ ...f, staffNote: v })} />
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={save.isPending || f.startMin < 0}>
            Save booking
          </button>
        </div>
        {r && <p className="muted" style={{ marginTop: 8 }}>Booked {fmtDateTime(r.createdAt)}</p>}
      </form>
    </Dialog>
  );
}
