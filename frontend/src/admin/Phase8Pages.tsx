import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MediaPicker } from '../components/admin/MediaPicker';
import { MoneyInput } from '../components/admin/MoneyInput';
import { Dialog, FormError, PageHead, Pager, fmtDateTime } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api, ApiError } from '../services/api';
import type { Paged } from '../types/admin';
import { fmtMin } from '../utils/hours';
import { money } from '../utils/money';

/* ================= Customers ================= */
interface Cust {
  _id: string;
  name: string;
  phone: string;
  email: string;
  orderCount: number;
  totalSpentCents: number;
  reservationCount: number;
  lastOrderAt?: string;
  lastVisitAt?: string;
  notes: string;
  tags: string[];
  marketingOptIn: boolean;
  createdAt: string;
}
interface CustDetail extends Cust {
  orders: { _id: string; number: string; totalCents: number; status: string; createdAt: string; fulfilment: string }[];
  reservations: { _id: string; code: string; date: string; startMin: number; partySize: number; status: string }[];
}

export function CustomersPage() {
  return (
    <RequirePerm perm="customers.read">
      <CustomersInner />
    </RequirePerm>
  );
}
function CustomersInner() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['admin', 'customers', page, q, sort],
    queryFn: () => api.get<Paged<Cust>>(`/api/admin/customers?page=${page}&limit=30&sort=${sort}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHead eyebrow="People who ordered or booked" title="Customers" />
      <div className="toolbar">
        <input type="search" placeholder="Name, phone or email" aria-label="Search customers" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} />
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="recent">Most recent</option>
          <option value="spend">Highest spend</option>
          <option value="orders">Most orders</option>
          <option value="name">Name</option>
        </select>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Orders</th>
              <th>Spent online</th>
              <th>Bookings</th>
              <th>Last order</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.items.map((c) => (
              <tr key={c._id} style={{ cursor: 'pointer' }} onClick={() => setOpen(c._id)}>
                <td>
                  <b>{c.name}</b> {c.tags.map((t) => <span key={t} className="pill">{t}</span>)}
                  <div className="muted">
                    {c.phone}
                    {c.email && ` · ${c.email}`}
                  </div>
                </td>
                <td>{c.orderCount}</td>
                <td>{money(c.totalSpentCents)}</td>
                <td>{c.reservationCount}</td>
                <td className="muted">{fmtDateTime(c.lastOrderAt)}</td>
              </tr>
            ))}
            {list.data?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-state">
                  No customers yet. They appear here after their first order or booking.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {list.data && <Pager page={page} limit={list.data.limit} total={list.data.total} onPage={setPage} />}
      {open && <CustomerDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
function CustomerDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'customer', id], queryFn: () => api.get<CustDetail>(`/api/admin/customers/${id}`) });
  const [notes, setNotes] = useState<string | null>(null);
  const [tags, setTags] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.patch(`/api/admin/customers/${id}`, { notes: notes ?? q.data!.notes, tags: (tags ?? q.data!.tags.join(', ')).split(',').map((t) => t.trim()).filter(Boolean) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'customers'] });
      qc.invalidateQueries({ queryKey: ['admin', 'customer', id] });
    },
  });
  const c = q.data;
  if (!c) return null;
  return (
    <Dialog title={c.name} onClose={onClose}>
      <p>
        <a href={`tel:${c.phone}`}>{c.phone}</a>
        {c.email && (
          <>
            {' · '}
            <a href={`mailto:${c.email}`}>{c.email}</a>
          </>
        )}
      </p>
      <p className="muted">
        Customer since {fmtDateTime(c.createdAt)} · {c.orderCount} orders · {money(c.totalSpentCents)} · {c.reservationCount} bookings
      </p>
      <FormError error={save.error} />
      <fieldset disabled={!can('customers.write')} style={{ border: 0, padding: 0, margin: '12px 0' }}>
        <div className="field">
          <label htmlFor="c-notes">Staff notes (allergies, preferences)</label>
          <textarea id="c-notes" rows={3} maxLength={1000} value={notes ?? c.notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="c-tags">Tags (comma separated)</label>
          <input id="c-tags" value={tags ?? c.tags.join(', ')} onChange={(e) => setTags(e.target.value)} />
        </div>
        {can('customers.write') && (
          <button className="btn btn-red btn-sm" disabled={save.isPending} onClick={() => save.mutate()}>
            Save notes
          </button>
        )}
        {save.isSuccess && <span className="pill ok" style={{ marginLeft: 8 }}>Saved</span>}
      </fieldset>
      <div className="perm-group">
        <h3>Orders</h3>
        {c.orders.length === 0 && <p className="muted">None.</p>}
        {c.orders.map((o) => (
          <div key={o._id} className="muted" style={{ fontSize: '.88rem' }}>
            {o.number} · {fmtDateTime(o.createdAt)} · {money(o.totalCents)} · {o.status.toLowerCase().replaceAll('_', ' ')}
          </div>
        ))}
      </div>
      <div className="perm-group">
        <h3>Bookings</h3>
        {c.reservations.length === 0 && <p className="muted">None.</p>}
        {c.reservations.map((r) => (
          <div key={r._id} className="muted" style={{ fontSize: '.88rem' }}>
            {r.code} · {r.date} {fmtMin(r.startMin)} · {r.partySize} guests · {r.status.toLowerCase()}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

/* ================= Offers: coupons + promotions ================= */
interface CouponT {
  _id: string;
  code: string;
  description: string;
  type: 'percent' | 'fixed';
  value: number;
  minSubtotalCents: number;
  maxDiscountCents: number;
  startsAt?: string | null;
  endsAt?: string | null;
  usageLimit: number;
  usedCount: number;
  perCustomerLimit: number;
  isActive: boolean;
}
interface PromoT {
  _id: string;
  title: string;
  body: string;
  image?: { _id: string; url: string } | null;
  coupon?: { _id: string; code: string } | null;
  ctaLabel: string;
  ctaLink: string;
  startsAt?: string | null;
  endsAt?: string | null;
  isPublished: boolean;
}
const dateOnly = (s?: string | null) => (s ? s.slice(0, 10) : '');
const describeCoupon = (c: CouponT) => (c.type === 'percent' ? `${c.value}% off` : `${money(c.value)} off`) + (c.minSubtotalCents ? ` orders over ${money(c.minSubtotalCents)}` : '') + (c.maxDiscountCents ? `, max ${money(c.maxDiscountCents)}` : '');

export function OffersPage() {
  return (
    <RequirePerm perm="offers.read">
      <OffersInner />
    </RequirePerm>
  );
}
function OffersInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const coupons = useQuery({ queryKey: ['admin', 'coupons'], queryFn: () => api.get<CouponT[]>('/api/admin/offers/coupons') });
  const promos = useQuery({ queryKey: ['admin', 'promotions'], queryFn: () => api.get<PromoT[]>('/api/admin/offers/promotions') });
  const [editC, setEditC] = useState<CouponT | 'new' | null>(null);
  const [editP, setEditP] = useState<PromoT | 'new' | null>(null);
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'coupons'] });
    qc.invalidateQueries({ queryKey: ['admin', 'promotions'] });
    qc.invalidateQueries({ queryKey: ['public'] });
  };
  const toggle = useMutation({ mutationFn: (c: CouponT) => api.patch(`/api/admin/offers/coupons/${c._id}`, { isActive: !c.isActive }), onSuccess: inv });
  const delC = useMutation({ mutationFn: (c: CouponT) => api.del(`/api/admin/offers/coupons/${c._id}`), onSuccess: inv });
  const delP = useMutation({ mutationFn: (p: PromoT) => api.del(`/api/admin/offers/promotions/${p._id}`), onSuccess: inv });
  const w = can('offers.write');
  return (
    <>
      <PageHead eyebrow="Deals" title="Offers & coupons" />
      <FormError error={toggle.error ?? delC.error ?? delP.error} />
      <section className="card" style={{ marginBottom: 18 }}>
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem' }}>Discount codes</h2>
          {w && (
            <button className="btn btn-red btn-sm" onClick={() => setEditC('new')}>
              New code
            </button>
          )}
        </div>
        <table className="t">
          <tbody>
            {coupons.data?.map((c) => (
              <tr key={c._id}>
                <td>
                  <b>{c.code}</b> <span className={`pill ${c.isActive ? 'ok' : 'off'}`}>{c.isActive ? 'On' : 'Off'}</span>
                  <div className="muted">{c.description || describeCoupon(c)}</div>
                </td>
                <td className="muted">
                  {dateOnly(c.startsAt) || '—'} → {dateOnly(c.endsAt) || 'no end'}
                </td>
                <td>
                  Used {c.usedCount}
                  {c.usageLimit ? ` / ${c.usageLimit}` : ''}
                </td>
                <td>
                  {w && (
                    <div className="actions">
                      <button className="btn btn-plain btn-sm" onClick={() => setEditC(c)}>
                        Edit
                      </button>
                      <button className="btn btn-plain btn-sm" onClick={() => toggle.mutate(c)}>
                        {c.isActive ? 'Switch off' : 'Switch on'}
                      </button>
                      {c.usedCount === 0 && (
                        <button className="btn btn-plain btn-sm" onClick={() => confirm(`Delete ${c.code}?`) && delC.mutate(c)}>
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {coupons.data?.length === 0 && (
              <tr>
                <td className="muted">No discount codes yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
      <section className="card">
        <div className="page-head" style={{ marginBottom: 10 }}>
          <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem' }}>Promotions on the website</h2>
          {w && (
            <button className="btn btn-red btn-sm" onClick={() => setEditP('new')}>
              New promotion
            </button>
          )}
        </div>
        <table className="t">
          <tbody>
            {promos.data?.map((p) => (
              <tr key={p._id}>
                <td>
                  <b>{p.title}</b> <span className={`pill ${p.isPublished ? 'ok' : 'off'}`}>{p.isPublished ? 'Published' : 'Draft'}</span>
                  {p.coupon && <span className="pill">{p.coupon.code}</span>}
                  <div className="muted">{p.body}</div>
                </td>
                <td className="muted">
                  {dateOnly(p.startsAt) || 'now'} → {dateOnly(p.endsAt) || 'no end'}
                </td>
                <td>
                  {w && (
                    <div className="actions">
                      <button className="btn btn-plain btn-sm" onClick={() => setEditP(p)}>
                        Edit
                      </button>
                      <button className="btn btn-plain btn-sm" onClick={() => confirm(`Delete "${p.title}"?`) && delP.mutate(p)}>
                        Delete
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {promos.data?.length === 0 && (
              <tr>
                <td className="muted">No promotions yet. Published ones show on the Offers page.</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
      {editC && <CouponDialog c={editC === 'new' ? null : editC} onClose={() => setEditC(null)} onSaved={inv} />}
      {editP && <PromoDialog p={editP === 'new' ? null : editP} coupons={coupons.data ?? []} onClose={() => setEditP(null)} onSaved={inv} />}
    </>
  );
}
function CouponDialog({ c, onClose, onSaved }: { c: CouponT | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    code: c?.code ?? '',
    description: c?.description ?? '',
    type: c?.type ?? 'percent',
    value: c?.value ?? 10,
    minSubtotalCents: c?.minSubtotalCents ?? 0,
    maxDiscountCents: c?.maxDiscountCents ?? 0,
    startsAt: dateOnly(c?.startsAt),
    endsAt: dateOnly(c?.endsAt),
    usageLimit: c?.usageLimit ?? 0,
    perCustomerLimit: c?.perCustomerLimit ?? 0,
  });
  const save = useMutation({
    mutationFn: () => {
      const dates = { startsAt: f.startsAt || null, endsAt: f.endsAt || null };
      if (c) {
        const { code: _c, type: _t, value: _v, ...rest } = f;
        return api.patch(`/api/admin/offers/coupons/${c._id}`, { ...rest, ...dates });
      }
      return api.post('/api/admin/offers/coupons', { ...f, ...dates });
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fields : undefined;
  return (
    <Dialog title={c ? `Edit ${c.code}` : 'New discount code'} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <FormError error={save.error} />
        <div className="field">
          <label htmlFor="cp-code">Code customers type</label>
          <input id="cp-code" value={f.code} disabled={!!c} maxLength={30} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
          {fe?.code && <span className="err">{fe.code}</span>}
        </div>
        <div className="field">
          <label htmlFor="cp-desc">Description (staff only)</label>
          <input id="cp-desc" value={f.description} maxLength={200} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </div>
        <div className="toolbar">
          <select aria-label="Type" value={f.type} disabled={!!c} onChange={(e) => setF({ ...f, type: e.target.value as 'percent' | 'fixed', value: e.target.value === 'percent' ? 10 : 500 })}>
            <option value="percent">Percent off</option>
            <option value="fixed">Dollar amount off</option>
          </select>
          {f.type === 'percent' ? (
            <input type="number" aria-label="Percent" min={1} max={100} disabled={!!c} value={f.value} onChange={(e) => setF({ ...f, value: +e.target.value })} style={{ width: 90 }} />
          ) : (
            <MoneyInput compact label="Amount off" cents={f.value} onChange={(v) => !c && setF({ ...f, value: v })} />
          )}
        </div>
        {fe?.value && <span className="err">{fe.value}</span>}
        <MoneyInput label="Minimum order" cents={f.minSubtotalCents} onChange={(v) => setF({ ...f, minSubtotalCents: v })} />
        {f.type === 'percent' && <MoneyInput label="Maximum discount (0 = no cap)" cents={f.maxDiscountCents} onChange={(v) => setF({ ...f, maxDiscountCents: v })} />}
        <div className="toolbar">
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Starts</span>
            <input type="date" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
          </label>
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Ends</span>
            <input type="date" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />
          </label>
        </div>
        <div className="toolbar">
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Total uses (0 = unlimited)</span>
            <input type="number" min={0} value={f.usageLimit} onChange={(e) => setF({ ...f, usageLimit: +e.target.value })} />
          </label>
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Uses per customer (0 = unlimited)</span>
            <input type="number" min={0} value={f.perCustomerLimit} onChange={(e) => setF({ ...f, perCustomerLimit: +e.target.value })} />
          </label>
        </div>
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function PromoDialog({ p, coupons, onClose, onSaved }: { p: PromoT | null; coupons: CouponT[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    title: p?.title ?? '',
    body: p?.body ?? '',
    image: p?.image?._id ?? null,
    coupon: p?.coupon?._id ?? null,
    ctaLabel: p?.ctaLabel ?? 'Order now',
    ctaLink: p?.ctaLink ?? '/menu',
    startsAt: dateOnly(p?.startsAt),
    endsAt: dateOnly(p?.endsAt),
    isPublished: p?.isPublished ?? false,
  });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, startsAt: f.startsAt || null, endsAt: f.endsAt || null };
      return p ? api.patch(`/api/admin/offers/promotions/${p._id}`, body) : api.post('/api/admin/offers/promotions', body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fields : undefined;
  return (
    <Dialog title={p ? 'Edit promotion' : 'New promotion'} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <FormError error={save.error} />
        <div className="field">
          <label htmlFor="pr-title">Title</label>
          <input id="pr-title" value={f.title} required maxLength={100} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="pr-body">Text</label>
          <textarea id="pr-body" rows={3} maxLength={600} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </div>
        <MediaPicker label="Image (optional)" value={f.image} onChange={(id) => setF({ ...f, image: id })} />
        <div className="field">
          <label htmlFor="pr-coupon">Discount code to show (optional)</label>
          <select id="pr-coupon" value={f.coupon ?? ''} onChange={(e) => setF({ ...f, coupon: e.target.value || null })}>
            <option value="">None</option>
            {coupons.map((c) => (
              <option key={c._id} value={c._id}>
                {c.code}
              </option>
            ))}
          </select>
        </div>
        <div className="toolbar">
          <input aria-label="Button text" value={f.ctaLabel} maxLength={40} onChange={(e) => setF({ ...f, ctaLabel: e.target.value })} />
          <input aria-label="Button link" value={f.ctaLink} maxLength={200} placeholder="/menu" onChange={(e) => setF({ ...f, ctaLink: e.target.value })} />
        </div>
        {fe?.ctaLink && <span className="err">{fe.ctaLink}</span>}
        <div className="toolbar">
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Show from</span>
            <input type="date" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
          </label>
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Until</span>
            <input type="date" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={f.isPublished} onChange={(e) => setF({ ...f, isPublished: e.target.checked })} /> Published on the website
        </label>
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ================= Reviews moderation ================= */
interface ReviewT {
  _id: string;
  name: string;
  rating: number;
  body: string;
  verified: boolean;
  status: 'pending' | 'approved' | 'rejected';
  reply: string;
  createdAt: string;
}
export function ReviewsAdminPage() {
  return (
    <RequirePerm perm="reviews.read">
      <ReviewsInner />
    </RequirePerm>
  );
}
function ReviewsInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ['admin', 'reviews', status, page], queryFn: () => api.get<Paged<ReviewT>>(`/api/admin/reviews?status=${status}&page=${page}&limit=20`), placeholderData: keepPreviousData });
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'reviews'] });
    qc.invalidateQueries({ queryKey: ['public'] });
  };
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: object }) => api.patch(`/api/admin/reviews/${id}`, body), onSuccess: inv });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/api/admin/reviews/${id}`), onSuccess: inv });
  const w = can('reviews.write');
  return (
    <>
      <PageHead eyebrow="What guests say" title="Reviews">
        {(['pending', 'approved', 'rejected'] as const).map((s) => (
          <button key={s} className={`btn ${status === s ? 'btn-red' : 'btn-plain'}`} onClick={() => (setStatus(s), setPage(1))}>
            {s === 'pending' ? 'Waiting' : s}
          </button>
        ))}
      </PageHead>
      <FormError error={patch.error ?? del.error} />
      {list.data?.items.length === 0 && <div className="card empty-state">No reviews here.</div>}
      <div style={{ display: 'grid', gap: 12 }}>
        {list.data?.items.map((r) => (
          <article key={r._id} className="card">
            <div className="row-btns" style={{ justifyContent: 'space-between' }}>
              <span>
                <b>{r.name}</b> <span style={{ color: 'var(--red)' }}>{'★'.repeat(r.rating)}</span>
                <span className="muted">{'★'.repeat(5 - r.rating)}</span> {r.verified && <span className="pill ok">Verified order</span>}
              </span>
              <span className="muted">{fmtDateTime(r.createdAt)}</span>
            </div>
            <p style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{r.body}</p>
            {w && (
              <>
                <textarea
                  aria-label="Public reply"
                  placeholder="Reply publicly (optional)"
                  defaultValue={r.reply}
                  rows={2}
                  maxLength={1000}
                  style={{ width: '100%', font: 'inherit', padding: 8, borderRadius: 8, border: '1.5px solid var(--line)' }}
                  onBlur={(e) => e.target.value !== r.reply && patch.mutate({ id: r._id, body: { reply: e.target.value } })}
                />
                <div className="row-btns" style={{ justifyContent: 'flex-start' }}>
                  {r.status !== 'approved' && (
                    <button className="btn btn-red btn-sm" onClick={() => patch.mutate({ id: r._id, body: { status: 'approved' } })}>
                      Publish
                    </button>
                  )}
                  {r.status !== 'rejected' && (
                    <button className="btn btn-plain btn-sm" onClick={() => patch.mutate({ id: r._id, body: { status: 'rejected' } })}>
                      Hide
                    </button>
                  )}
                  <button className="btn btn-plain btn-sm" onClick={() => confirm('Delete this review permanently?') && del.mutate(r._id)}>
                    Delete
                  </button>
                </div>
              </>
            )}
            {!w && r.reply && <p className="muted">Reply: {r.reply}</p>}
          </article>
        ))}
      </div>
      {list.data && <Pager page={page} limit={list.data.limit} total={list.data.total} onPage={setPage} />}
    </>
  );
}
