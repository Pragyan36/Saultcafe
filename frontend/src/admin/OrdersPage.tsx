import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MoneyInput } from '../components/admin/MoneyInput';
import { Dialog, FormError, PageHead, Pager, fmtDateTime } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api } from '../services/api';
import type { Paged } from '../types/admin';
import { money } from '../utils/money';

export interface AdminOrder {
  _id: string;
  number: string;
  contact: { name: string; phone: string; email: string };
  fulfilment: 'pickup' | 'delivery';
  address?: { street: string; suburb: string; postcode: string };
  scheduledFor: string;
  scheduledLabel: string;
  asap: boolean;
  items: { name: string; qty: number; variation?: { name: string }; options: { group: string; name: string }[]; lineTotalCents: number; note?: string }[];
  subtotalCents: number;
  discountCents: number;
  couponCode?: string;
  deliveryFeeCents: number;
  totalCents: number;
  gstCents: number;
  notes: string;
  status: string;
  statusHistory: { status: string; at: string; by: string; note?: string }[];
  paymentMethod: 'in_store' | 'card';
  paymentStatus: string;
  createdAt: string;
}

const COLUMNS: [string, string][] = [
  ['PENDING', 'New'],
  ['ACCEPTED', 'Accepted'],
  ['PREPARING', 'Preparing'],
  ['READY', 'Ready'],
  ['OUT_FOR_DELIVERY', 'Out for delivery'],
];
const NEXT: Record<string, (o: AdminOrder) => [string, string][]> = {
  PENDING: () => [['ACCEPTED', 'Accept']],
  ACCEPTED: () => [['PREPARING', 'Start']],
  PREPARING: () => [['READY', 'Ready']],
  READY: (o) => (o.fulfilment === 'delivery' ? [['OUT_FOR_DELIVERY', 'Out for delivery']] : [['COMPLETED', 'Collected']]),
  OUT_FOR_DELIVERY: () => [['COMPLETED', 'Delivered']],
};
const PAY_PILL: Record<string, [string, string]> = {
  paid: ['ok', 'Paid'],
  unpaid: ['red', 'Pay at pickup'],
  failed: ['red', 'Payment failed'],
  refunded: ['off', 'Refunded'],
  awaiting_payment: ['off', 'Awaiting card'],
};
const timeOnly = (s: string) => new Intl.DateTimeFormat('en-AU', { timeStyle: 'short', timeZone: 'Australia/Hobart' }).format(new Date(s));

export function OrdersPage() {
  return (
    <RequirePerm perm="orders.read">
      <OrdersInner />
    </RequirePerm>
  );
}

function OrdersInner() {
  const [tab, setTab] = useState<'live' | 'all'>('live');
  const [open, setOpen] = useState<AdminOrder | null>(null);
  return (
    <>
      <PageHead eyebrow={tab === 'live' ? 'Updates every 15 seconds' : 'Search past orders'} title="Orders">
        <button className={`btn ${tab === 'live' ? 'btn-red' : 'btn-plain'}`} onClick={() => setTab('live')}>
          Live board
        </button>
        <button className={`btn ${tab === 'all' ? 'btn-red' : 'btn-plain'}`} onClick={() => setTab('all')}>
          All orders
        </button>
      </PageHead>
      {tab === 'live' ? <Board onOpen={setOpen} /> : <History onOpen={setOpen} />}
      {open && <OrderDialog id={open._id} onClose={() => setOpen(null)} />}
    </>
  );
}

function useStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.patch(`/api/admin/orders/${id}/status`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'orders'] }),
  });
}

function Board({ onOpen }: { onOpen: (o: AdminOrder) => void }) {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['admin', 'orders', 'live'], queryFn: () => api.get<Paged<AdminOrder>>('/api/admin/orders?active=true&limit=200'), refetchInterval: 15_000 });
  const st = useStatus();
  const orders = q.data?.items ?? [];
  const cols = COLUMNS.filter(([k]) => k !== 'OUT_FOR_DELIVERY' || orders.some((o) => o.fulfilment === 'delivery'));
  return (
    <>
      <FormError error={st.error} />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols.length}, minmax(220px, 1fr))`, gap: 14, overflowX: 'auto', alignItems: 'start' }}>
        {cols.map(([key, label]) => {
          const list = orders.filter((o) => o.status === key);
          return (
            <section key={key} className="card" style={{ padding: 14, background: key === 'PENDING' && list.length ? '#FFF5F6' : undefined }}>
              <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '.9rem', marginBottom: 10 }}>
                {label} <span className="pill">{list.length}</span>
              </h2>
              <div style={{ display: 'grid', gap: 10 }}>
                {list.map((o) => (
                  <article key={o._id} className="card" style={{ padding: 12, boxShadow: '0 0 0 1px var(--line)' }}>
                    <button type="button" className="link-btn" style={{ color: 'var(--ink)', textDecoration: 'none', textAlign: 'left' }} onClick={() => onOpen(o)}>
                      <b>{o.number}</b> · {o.contact.name}
                    </button>
                    <div className="muted" style={{ fontSize: '.82rem' }}>
                      {o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} {o.asap ? 'ASAP' : timeOnly(o.scheduledFor)} · {money(o.totalCents)}
                    </div>
                    <ul style={{ margin: '6px 0', paddingLeft: 18, fontSize: '.85rem' }}>
                      {o.items.map((i, k) => (
                        <li key={k}>
                          {i.qty} × {i.name}
                          {i.variation?.name && ` (${i.variation.name})`}
                          {i.options.length > 0 && <span className="muted"> · {i.options.map((x) => x.name).join(', ')}</span>}
                        </li>
                      ))}
                    </ul>
                    {o.notes && <div style={{ fontSize: '.82rem', background: 'var(--warn-bg)', color: 'var(--warn)', padding: '4px 8px', borderRadius: 6 }}>“{o.notes}”</div>}
                    <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className={`pill ${PAY_PILL[o.paymentStatus]?.[0] ?? ''}`}>{PAY_PILL[o.paymentStatus]?.[1] ?? o.paymentStatus}</span>
                      {can('orders.write') &&
                        (NEXT[o.status]?.(o) ?? []).map(([s, l]) => (
                          <button key={s} className="btn btn-red btn-sm" disabled={st.isPending} onClick={() => st.mutate({ id: o._id, status: s })}>
                            {l}
                          </button>
                        ))}
                    </div>
                  </article>
                ))}
                {list.length === 0 && <p className="muted" style={{ fontSize: '.85rem' }}>Nothing here.</p>}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}

function History({ onOpen }: { onOpen: (o: AdminOrder) => void }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [date, setDate] = useState('');
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['admin', 'orders', 'all', page, status, date, search],
    queryFn: () => api.get<Paged<AdminOrder>>(`/api/admin/orders?page=${page}&limit=30${status ? `&status=${status}` : ''}${date ? `&date=${date}` : ''}${search ? `&q=${encodeURIComponent(search)}` : ''}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <div className="toolbar">
        <input type="search" placeholder="Order number or name" aria-label="Search orders" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} />
        <input type="date" aria-label="Date" value={date} onChange={(e) => (setDate(e.target.value), setPage(1))} />
        <select aria-label="Status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
          <option value="">All statuses</option>
          {['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED', 'REFUNDED'].map((s) => (
            <option key={s} value={s}>
              {s.replaceAll('_', ' ').toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Order</th>
              <th>Customer</th>
              <th>For</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.items.map((o) => (
              <tr key={o._id} style={{ cursor: 'pointer' }} onClick={() => onOpen(o)}>
                <td>
                  <b>{o.number}</b>
                  <div className="muted">{fmtDateTime(o.createdAt)}</div>
                </td>
                <td>
                  {o.contact.name}
                  <div className="muted">{o.contact.phone}</div>
                </td>
                <td>
                  {o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} · {o.scheduledLabel}
                </td>
                <td>{money(o.totalCents)}</td>
                <td>
                  <span className="pill">{o.status.replaceAll('_', ' ')}</span> <span className={`pill ${PAY_PILL[o.paymentStatus]?.[0] ?? ''}`}>{PAY_PILL[o.paymentStatus]?.[1]}</span>
                </td>
              </tr>
            ))}
            {q.data?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-state">
                  No orders found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {q.data && <Pager page={page} limit={q.data.limit} total={q.data.total} onPage={setPage} />}
    </>
  );
}

function OrderDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'orders', 'one', id], queryFn: () => api.get<AdminOrder>(`/api/admin/orders/${id}`) });
  const st = useStatus();
  const inv = () => qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
  const paid = useMutation({ mutationFn: () => api.post(`/api/admin/orders/${id}/mark-paid`), onSuccess: inv });
  const [refundCents, setRefundCents] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const refund = useMutation({ mutationFn: () => api.post(`/api/admin/orders/${id}/refund`, { ...(refundCents ? { amountCents: refundCents } : {}), reason }), onSuccess: inv });
  const o = q.data;
  if (!o) return null;
  const canCancel = ['PENDING', 'ACCEPTED', 'PREPARING'].includes(o.status) && can('orders.write');
  return (
    <Dialog title={`Order ${o.number}`} onClose={onClose}>
      <FormError error={st.error ?? paid.error ?? refund.error} />
      <p>
        <b>{o.contact.name}</b> · <a href={`tel:${o.contact.phone}`}>{o.contact.phone}</a>
        {o.contact.email && ` · ${o.contact.email}`}
      </p>
      <p className="muted">
        {o.fulfilment === 'pickup' ? 'Pickup' : `Delivery to ${o.address?.street}, ${o.address?.suburb} ${o.address?.postcode}`} · {o.scheduledLabel}
      </p>
      <table className="t" style={{ margin: '12px 0' }}>
        <tbody>
          {o.items.map((i, k) => (
            <tr key={k}>
              <td>
                {i.qty} × {i.name}
                {i.variation?.name && ` (${i.variation.name})`}
                {i.options.length > 0 && <div className="muted">{i.options.map((x) => `${x.group}: ${x.name}`).join(', ')}</div>}
              </td>
              <td style={{ textAlign: 'right' }}>{money(i.lineTotalCents)}</td>
            </tr>
          ))}
          {o.discountCents > 0 && (
            <tr>
              <td>Discount {o.couponCode}</td>
              <td style={{ textAlign: 'right' }}>−{money(o.discountCents)}</td>
            </tr>
          )}
          {o.deliveryFeeCents > 0 && (
            <tr>
              <td>Delivery</td>
              <td style={{ textAlign: 'right' }}>{money(o.deliveryFeeCents)}</td>
            </tr>
          )}
          <tr>
            <td>
              <b>Total</b> <span className="muted">(GST {money(o.gstCents)})</span>
            </td>
            <td style={{ textAlign: 'right' }}>
              <b>{money(o.totalCents)}</b>
            </td>
          </tr>
        </tbody>
      </table>
      {o.notes && <p className="form-error" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>Note: {o.notes}</p>}
      <p>
        <span className="pill">{o.status.replaceAll('_', ' ')}</span> <span className={`pill ${PAY_PILL[o.paymentStatus]?.[0] ?? ''}`}>{PAY_PILL[o.paymentStatus]?.[1]}</span>
      </p>
      <div className="row-btns" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
        {can('orders.write') &&
          (NEXT[o.status]?.(o) ?? []).map(([s, l]) => (
            <button key={s} className="btn btn-red btn-sm" onClick={() => st.mutate({ id, status: s }, { onSuccess: () => q.refetch() })}>
              {l}
            </button>
          ))}
        {o.paymentMethod === 'in_store' && o.paymentStatus === 'unpaid' && can('orders.write') && (
          <button className="btn btn-plain btn-sm" onClick={() => paid.mutate(undefined, { onSuccess: () => q.refetch() })}>
            Mark paid
          </button>
        )}
        {canCancel && (
          <button className="btn btn-plain btn-sm" onClick={() => confirm(`Cancel order ${o.number}? The customer is emailed.`) && st.mutate({ id, status: 'CANCELLED' }, { onSuccess: () => q.refetch() })}>
            Cancel order
          </button>
        )}
      </div>
      {can('orders.refund') && o.paymentStatus === 'paid' && ['COMPLETED', 'CANCELLED'].includes(o.status) && (
        <div className="perm-group" style={{ marginTop: 14 }}>
          <h3>Refund</h3>
          <MoneyInput label="Amount (leave as total for a full refund)" cents={refundCents ?? o.totalCents} onChange={setRefundCents} />
          <div className="field">
            <label htmlFor="rf-reason">Reason</label>
            <input id="rf-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <button className="btn btn-dark btn-sm" disabled={refund.isPending} onClick={() => confirm('Issue this refund? Card refunds go back through Stripe.') && refund.mutate(undefined, { onSuccess: () => q.refetch() })}>
            Refund {money(refundCents ?? o.totalCents)}
          </button>
        </div>
      )}
      <div className="perm-group" style={{ marginTop: 14 }}>
        <h3>History</h3>
        {o.statusHistory.map((h, k) => (
          <div key={k} className="muted" style={{ fontSize: '.85rem' }}>
            {fmtDateTime(h.at)} · {h.status.replaceAll('_', ' ').toLowerCase()} · {h.by}
            {h.note ? ` · ${h.note}` : ''}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
