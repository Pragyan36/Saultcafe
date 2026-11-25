import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useHours, useSettings } from '../hooks/usePublic';
import { telHref } from '../layouts/SiteLayout';
import { api, ApiError } from '../services/api';
import { fmtMin } from '../utils/hours';
import { InfoLayout, PageHero } from './InfoPages';

interface Slots { date: string; slots: { min: number; label: string; left: number }[]; closedLabel?: string }
interface Booking { code: string; name: string; date: string; startMin: number; time: string; partySize: number; requests: string; status: string; token?: string }

const longDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const STATUS_TEXT: Record<string, string> = {
  PENDING: "Request received. We'll confirm by email or phone shortly.",
  CONFIRMED: 'Confirmed. See you then!',
  REJECTED: "Sorry, we couldn't take this booking.",
  CANCELLED: 'This booking was cancelled.',
  SEATED: 'Enjoy your meal!',
  COMPLETED: 'Thanks for visiting.',
  NO_SHOW: 'We missed you at this booking.',
};

const schema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(100),
  phone: z.string().trim().regex(/^[+\d][\d\s()-]{7,}$/, 'Enter a phone number like 0412 345 678.'),
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email.')]),
  requests: z.string().trim().max(500),
  website: z.string().max(0),
});

export function ReservePage() {
  const { data: s } = useSettings();
  const { data: hours } = useHours();
  const nav = useNavigate();
  const today = hours?.status.now.date;
  const [date, setDate] = useState('');
  const [party, setParty] = useState(2);
  const [slot, setSlot] = useState<number | null>(null);
  useEffect(() => {
    if (today && !date) setDate(today);
  }, [today, date]);

  const enabled = !!s?.reservations.enabled;
  const slots = useQuery({
    queryKey: ['public', 'slots', date, party],
    queryFn: () => api.get<Slots>(`/api/reservations/availability?date=${date}&party=${party}`),
    enabled: enabled && !!date,
  });
  useEffect(() => setSlot(null), [date, party]);

  const f = useForm({ resolver: zodResolver(schema), defaultValues: { name: '', phone: '', email: '', requests: '', website: '' } });
  const book = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => api.post<Booking>('/api/reservations', { ...v, date, startMin: slot, partySize: party }),
    onSuccess: (b) => nav(`/reservation/${b.code}?t=${b.token}`, { replace: true }),
    onError: () => slots.refetch(),
  });
  const e = f.formState.errors;
  const max = s?.reservations.maxPartySize ?? 8;

  return (
    <InfoLayout>
      <PageHero eyebrow="Save your seat" title="Book a table" intro={enabled ? 'Pick a day, time and group size. We hold your table for the time you choose.' : undefined} />
      <section className="sec band">
        <div className="inner" style={{ maxWidth: 760 }}>
          {s && !enabled && (
            <div className="prose">
              <p>Online bookings aren't open at the moment.{s.phone && <> Call us on <a href={telHref(s.phone)}>{s.phone}</a> and we'll look after you.</>}</p>
              <p><Link className="btn btn-red" to="/menu">See the menu</Link></p>
            </div>
          )}
          {enabled && (
            <form className="form" noValidate onSubmit={f.handleSubmit((v) => book.mutate(v))}>
              <div className="row">
                <div className="fld">
                  <label htmlFor="r-date">Date</label>
                  <input id="r-date" type="date" min={today} value={date} onChange={(ev) => setDate(ev.target.value)} required />
                </div>
                <div className="fld">
                  <label htmlFor="r-party">Guests</label>
                  <select id="r-party" value={party} onChange={(ev) => setParty(+ev.target.value)}>
                    {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{n} {n === 1 ? 'guest' : 'guests'}</option>
                    ))}
                  </select>
                  {s?.phone && <span style={{ fontSize: '.85rem', color: 'var(--ink-2)' }}>More than {max}? Call <a href={telHref(s.phone)}>{s.phone}</a>.</span>}
                </div>
              </div>
              <fieldset className="fld" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend style={{ fontWeight: 700, fontSize: '.9rem', marginBottom: 8 }}>Time</legend>
                {slots.isLoading && <p>Checking availability…</p>}
                {slots.data && slots.data.slots.length === 0 && (
                  <p className="err-box">{slots.data.closedLabel ? `We're closed on ${longDate(date)}${slots.data.closedLabel !== 'Closed' ? ` (${slots.data.closedLabel})` : ''}.` : date === today ? 'No more bookable times today. Please choose another day.' : 'No tables left for that group on this day. Try another day or fewer guests.'}</p>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {slots.data?.slots.map((x) => (
                    <button
                      key={x.min}
                      type="button"
                      className={`btn ${slot === x.min ? 'btn-red' : 'btn-dark'}`}
                      style={{ minHeight: 42, padding: '0 16px' }}
                      aria-pressed={slot === x.min}
                      onClick={() => setSlot(x.min)}
                    >
                      {x.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="row">
                <div className="fld">
                  <label htmlFor="r-name">Name</label>
                  <input id="r-name" autoComplete="name" {...f.register('name')} />
                  {e.name && <span className="err">{e.name.message}</span>}
                </div>
                <div className="fld">
                  <label htmlFor="r-phone">Mobile</label>
                  <input id="r-phone" type="tel" autoComplete="tel" placeholder="04xx xxx xxx" {...f.register('phone')} />
                  {e.phone && <span className="err">{e.phone.message}</span>}
                </div>
              </div>
              <div className="fld">
                <label htmlFor="r-email">Email (for your confirmation)</label>
                <input id="r-email" type="email" autoComplete="email" {...f.register('email')} />
                {e.email && <span className="err">{e.email.message}</span>}
              </div>
              <div className="fld">
                <label htmlFor="r-req">Special requests (optional)</label>
                <textarea id="r-req" rows={3} placeholder="High chair, allergies, birthday…" {...f.register('requests')} />
              </div>
              <div className="hp" aria-hidden="true">
                <input tabIndex={-1} autoComplete="off" {...f.register('website')} />
              </div>
              {book.error && <div className="err-box" role="alert">{book.error instanceof ApiError ? book.error.message : 'Booking failed. Please try again.'}</div>}
              <div>
                <button className="btn btn-red" disabled={slot === null || book.isPending}>
                  {slot === null ? 'Choose a time' : book.isPending ? 'Booking…' : `Book ${fmtMin(slot)} for ${party}`}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </InfoLayout>
  );
}

export function ReservationPage() {
  const { code = '' } = useParams();
  const [params] = useSearchParams();
  const t = params.get('t') ?? '';
  const q = useQuery({ queryKey: ['booking', code, t], queryFn: () => api.get<Booking>(`/api/reservations/${code}?t=${encodeURIComponent(t)}`), enabled: !!t, retry: false });
  const cancel = useMutation({ mutationFn: () => api.post<Booking>(`/api/reservations/${code}/cancel`, { t }), onSuccess: () => q.refetch() });
  const b = q.data;
  return (
    <InfoLayout>
      <PageHero eyebrow={`Booking ${code}`} title={b ? (b.status === 'CANCELLED' ? 'Booking cancelled' : 'Your booking') : 'Your booking'} />
      <section className="sec band">
        <div className="inner prose">
          {(!t || q.isError) && <p>We couldn't find that booking. Use the link from your confirmation email.</p>}
          {b && (
            <>
              <p className={b.status === 'CONFIRMED' || b.status === 'PENDING' ? 'ok-box' : 'err-box'} role="status">{STATUS_TEXT[b.status]}</p>
              <p>
                <b>{b.name}</b>, {longDate(b.date)} at {b.time} for {b.partySize} {b.partySize === 1 ? 'guest' : 'guests'}.
              </p>
              {b.requests && <p>Requests: {b.requests}</p>}
              <p>Keep this page's link to check or cancel your booking.</p>
              {cancel.error && <p className="err-box">{cancel.error instanceof ApiError ? cancel.error.message : 'Could not cancel.'}</p>}
              {(b.status === 'PENDING' || b.status === 'CONFIRMED') && (
                <div>
                  <button className="btn btn-dark" disabled={cancel.isPending} onClick={() => confirm('Cancel this booking?') && cancel.mutate()}>
                    Cancel booking
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </InfoLayout>
  );
}
