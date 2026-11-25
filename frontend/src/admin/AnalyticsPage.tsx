import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHead } from '../components/admin/ui';
import { RequirePerm } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { money } from '../utils/money';

interface Sales {
  range: { from: string; to: string; group: string };
  totals: { orders: number; revenueCents: number; gstCents: number; discountCents: number; deliveryFeeCents: number; customers: number; averageOrderCents: number };
  series: { period: string; orders: number; revenueCents: number }[];
  byFulfilment: Record<string, { orders: number; revenueCents: number }>;
  byPayment: Record<string, { orders: number; revenueCents: number }>;
  topItems: { name: string; qty: number; revenueCents: number }[];
  byHour: { hour: number; orders: number }[];
  coupons: { code: string; orders: number; discountCents: number; revenueCents: number }[];
  statuses: Record<string, number>;
  reservations: Record<string, { bookings: number; covers: number }>;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));

export function AnalyticsPage() {
  return (
    <RequirePerm perm="analytics.read">
      <AnalyticsInner />
    </RequirePerm>
  );
}

function AnalyticsInner() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(daysAgo(0));
  const [group, setGroup] = useState<'day' | 'week' | 'month'>('day');
  const q = useQuery({
    queryKey: ['admin', 'analytics', from, to, group],
    queryFn: () => api.get<Sales>(`/api/admin/analytics/sales?from=${from}&to=${to}&group=${group}`),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  const preset = (days: number) => {
    setFrom(daysAgo(days - 1));
    setTo(daysAgo(0));
  };

  const csv = () => {
    if (!d) return;
    const rows = [['Period', 'Orders', 'Sales (AUD)'], ...d.series.map((s) => [s.period, String(s.orders), (s.revenueCents / 100).toFixed(2)])];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sault-sales-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <PageHead eyebrow="Online orders" title="Sales analytics">
        <button className="btn btn-plain" onClick={csv} disabled={!d?.series.length}>
          Download CSV
        </button>
      </PageHead>
      {/* Filters: one row above the charts */}
      <div className="toolbar">
        {[7, 30, 90].map((n) => (
          <button key={n} className="btn btn-plain btn-sm" onClick={() => preset(n)}>
            Last {n} days
          </button>
        ))}
        <input type="date" aria-label="From" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" aria-label="To" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        <select aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value as 'day')}>
          <option value="day">By day</option>
          <option value="week">By week</option>
          <option value="month">By month</option>
        </select>
      </div>
      {q.isError && <div className="form-error">Could not load analytics.</div>}
      {d && (
        <>
          <div className="grid-stats">
            <Stat value={money(d.totals.revenueCents)} label="Sales (GST incl.)" />
            <Stat value={String(d.totals.orders)} label="Orders" />
            <Stat value={money(d.totals.averageOrderCents)} label="Average order" />
            <Stat value={String(d.totals.customers)} label="Customers" />
            <Stat value={money(d.totals.discountCents)} label="Discounts given" />
            <Stat value={money(d.totals.gstCents)} label="GST collected" />
          </div>

          <section className="card" style={{ marginBottom: 18 }}>
            <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 12 }}>Sales by {group}</h2>
            {d.series.length === 0 ? <p className="muted">No completed online orders in this range yet.</p> : <BarChart data={d.series} />}
          </section>

          <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', alignItems: 'start' }}>
            <section className="card">
              <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 12 }}>Best sellers</h2>
              <table className="t">
                <thead>
                  <tr>
                    <th>Dish</th>
                    <th style={{ textAlign: 'right' }}>Sold</th>
                    <th style={{ textAlign: 'right' }}>Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {d.topItems.map((i) => (
                    <tr key={i.name}>
                      <td>{i.name}</td>
                      <td style={{ textAlign: 'right' }}>{i.qty}</td>
                      <td style={{ textAlign: 'right' }}>{money(i.revenueCents)}</td>
                    </tr>
                  ))}
                  {d.topItems.length === 0 && (
                    <tr>
                      <td className="muted">No data.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
            <section className="card">
              <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 12 }}>Breakdown</h2>
              <table className="t">
                <tbody>
                  {Object.entries(d.byFulfilment).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k === 'pickup' ? 'Pickup' : 'Delivery'}</td>
                      <td style={{ textAlign: 'right' }}>{v.orders} orders</td>
                      <td style={{ textAlign: 'right' }}>{money(v.revenueCents)}</td>
                    </tr>
                  ))}
                  {Object.entries(d.byPayment).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k === 'card' ? 'Paid online' : 'Paid at pickup'}</td>
                      <td style={{ textAlign: 'right' }}>{v.orders} orders</td>
                      <td style={{ textAlign: 'right' }}>{money(v.revenueCents)}</td>
                    </tr>
                  ))}
                  {(d.statuses.CANCELLED || d.statuses.REFUNDED) && (
                    <tr>
                      <td>Cancelled / refunded</td>
                      <td style={{ textAlign: 'right' }}>{(d.statuses.CANCELLED ?? 0) + (d.statuses.REFUNDED ?? 0)} orders</td>
                      <td />
                    </tr>
                  )}
                  {Object.entries(d.reservations).map(([k, v]) => (
                    <tr key={k}>
                      <td>Bookings {k.toLowerCase().replace('_', ' ')}</td>
                      <td style={{ textAlign: 'right' }}>{v.bookings}</td>
                      <td style={{ textAlign: 'right' }}>{v.covers} guests</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="card">
              <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 12 }}>Busiest ordering hours</h2>
              {d.byHour.length === 0 ? (
                <p className="muted">No data.</p>
              ) : (
                <BarChart data={d.byHour.map((h) => ({ period: `${((h.hour + 11) % 12) + 1}${h.hour < 12 ? 'am' : 'pm'}`, orders: h.orders, revenueCents: 0 }))} metric="orders" height={160} />
              )}
            </section>
            {d.coupons.length > 0 && (
              <section className="card">
                <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 12 }}>Discount codes</h2>
                <table className="t">
                  <tbody>
                    {d.coupons.map((c) => (
                      <tr key={c.code}>
                        <td>
                          <b>{c.code}</b>
                        </td>
                        <td style={{ textAlign: 'right' }}>{c.orders} orders</td>
                        <td style={{ textAlign: 'right' }}>−{money(c.discountCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
          <p className="muted" style={{ marginTop: 14, fontSize: '.85rem' }}>
            Counts online orders only (not counter sales), excluding cancelled, refunded and unfinished card checkouts. Times in {`Australia/Hobart`}.
          </p>
        </>
      )}
    </>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="card stat">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

/** Single-series bar chart: brand red bars, 4px rounded tops on the baseline, 2px gaps, recessive grid, hover tooltip, table fallback. */
function BarChart({ data, metric = 'revenue', height = 220 }: { data: { period: string; orders: number; revenueCents: number }[]; metric?: 'revenue' | 'orders'; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const val = (x: (typeof data)[number]) => (metric === 'revenue' ? x.revenueCents : x.orders);
  const max = Math.max(1, ...data.map(val));
  const W = 800;
  const padL = 56;
  const padB = 26;
  const H = height;
  const plotH = H - padB - 8;
  const bw = (W - padL) / data.length;
  const ticks = [0, 0.5, 1].map((t) => t * max);
  const fmt = (v: number) => (metric === 'revenue' ? `$${Math.round(v / 100).toLocaleString('en-AU')}` : String(Math.round(v)));
  const labelEvery = Math.ceil(data.length / 10);
  const h = hover !== null ? data[hover] : null;
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${metric === 'revenue' ? 'Sales' : 'Orders'} chart`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => {
          const y = 8 + plotH - (t / max) * plotH;
          return (
            <g key={t}>
              <line x1={padL} x2={W} y1={y} y2={y} stroke="rgba(30,20,18,.10)" strokeWidth={1} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#6B5750">
                {fmt(t)}
              </text>
            </g>
          );
        })}
        {data.map((x, i) => {
          const v = val(x);
          const bh = Math.max(v ? 2 : 0, (v / max) * plotH);
          const x0 = padL + i * bw + 1;
          const w = Math.max(1, bw - 2);
          const y = 8 + plotH - bh;
          const r = Math.min(4, w / 2, bh);
          return (
            <g key={x.period} onMouseEnter={() => setHover(i)}>
              {/* hit target bigger than the mark */}
              <rect x={padL + i * bw} y={8} width={bw} height={plotH} fill="transparent" />
              <path
                d={`M${x0},${8 + plotH} V${y + r} Q${x0},${y} ${x0 + r},${y} H${x0 + w - r} Q${x0 + w},${y} ${x0 + w},${y + r} V${8 + plotH} Z`}
                fill={hover === i ? '#A3001A' : '#D00020'}
              />
              {i % labelEvery === 0 && (
                <text x={x0 + w / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#6B5750">
                  {x.period.length === 10 ? x.period.slice(5) : x.period}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {h && (
        <div
          role="status"
          style={{ position: 'absolute', top: 0, right: 0, background: 'var(--ink)', color: 'var(--white)', borderRadius: 8, padding: '6px 10px', fontSize: '.85rem', pointerEvents: 'none' }}
        >
          <b>{h.period}</b> · {metric === 'revenue' ? `${money(h.revenueCents)} · ${h.orders} orders` : `${h.orders} orders`}
        </div>
      )}
      <details style={{ marginTop: 8 }}>
        <summary className="muted" style={{ cursor: 'pointer', fontSize: '.85rem' }}>
          Show as table
        </summary>
        <table className="t">
          <tbody>
            {data.map((x) => (
              <tr key={x.period}>
                <td>{x.period}</td>
                <td style={{ textAlign: 'right' }}>{x.orders} orders</td>
                {metric === 'revenue' && <td style={{ textAlign: 'right' }}>{money(x.revenueCents)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
