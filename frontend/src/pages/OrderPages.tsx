import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Icon } from '../components/site/Sprite';
import { telHref } from '../layouts/SiteLayout';
import { useOrderLive } from '../hooks/useRealtime';
import { api } from '../services/api';
import { cart } from '../stores/cart';
import { forgetOrders, savedOrders } from '../stores/orders';
import { money } from '../utils/money';
import { InfoLayout, PageHero } from './InfoPages';

interface Tracked {
  number: string;
  status: string;
  statusHistory: { status: string; at: string }[];
  fulfilment: 'pickup' | 'delivery';
  address?: { street: string; suburb: string };
  scheduledLabel: string;
  name: string;
  items: { name: string; qty: number; variation?: string; options: string[]; lineTotalCents: number }[];
  subtotalCents: number;
  discountCents: number;
  couponCode?: string;
  deliveryFeeCents: number;
  totalCents: number;
  gstCents: number;
  paymentMethod: 'in_store' | 'card';
  paymentStatus: string;
  pickupAddress?: string;
  phone?: string;
  createdAt: string;
}

const STEPS_PICKUP = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'COMPLETED'];
const STEPS_DELIVERY = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED'];
const LABEL: Record<string, string> = {
  PENDING: 'Received',
  ACCEPTED: 'Accepted',
  PREPARING: 'Being prepared',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'On its way',
  COMPLETED: 'Done',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};
const PAY: Record<string, string> = {
  unpaid: 'Pay at the counter when you collect',
  awaiting_payment: 'Waiting for card payment',
  paid: 'Paid',
  failed: 'Card payment failed — please call us',
  refunded: 'Refunded',
};

export function OrderStatusPage() {
  const { publicId = '' } = useParams();
  const [params] = useSearchParams();
  const t = params.get('t') ?? '';
  const q = useQuery({
    queryKey: ['track', publicId, t],
    queryFn: () => api.get<Tracked>(`/api/orders/track/${publicId}?t=${encodeURIComponent(t)}`),
    enabled: !!t,
    retry: false,
    refetchInterval: (query) => (['COMPLETED', 'CANCELLED', 'REFUNDED'].includes(query.state.data?.status ?? '') ? false : 15_000),
  });
  useOrderLive(publicId, t, () => void q.refetch());
  const o = q.data;
  // Returning from Stripe with a successful payment: the cart can be emptied.
  if (params.get('redirect_status') === 'succeeded' && cart.get().length) cart.clear();
  const steps = o?.fulfilment === 'delivery' ? STEPS_DELIVERY : STEPS_PICKUP;
  const at = o ? steps.indexOf(o.status) : -1;

  return (
    <InfoLayout>
      <PageHero eyebrow={o ? `Order ${o.number}` : 'Your order'} title={o ? LABEL[o.status] ?? o.status : 'Your order'} intro={o ? `${o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} ${o.scheduledLabel}` : undefined} />
      <section className="sec band">
        <div className="inner split">
          <div>
            {(!t || q.isError) && <p>We couldn't find that order. Use the link from your confirmation, or see <Link to="/orders">your orders</Link>.</p>}
            {o && (
              <>
                {at >= 0 && (
                  <ol className="checks" style={{ gridTemplateColumns: 'minmax(0,1fr)', marginTop: 0 }} aria-label="Order progress">
                    {steps.map((s, k) => (
                      <li key={s} style={{ opacity: k <= at ? 1 : 0.35 }}>
                        {LABEL[s]}
                        {k === at && k < steps.length - 1 ? ' · now' : ''}
                      </li>
                    ))}
                  </ol>
                )}
                {at < 0 && <p className="err-box">This order was {LABEL[o.status]?.toLowerCase()}. Questions? {o.phone && <a href={telHref(o.phone)}>Call {o.phone}</a>}</p>}
                <div className="prose" style={{ marginTop: 24 }}>
                  <p>
                    <b>{o.fulfilment === 'pickup' ? `Pick up from ${o.pickupAddress}` : `Delivering to ${o.address?.street}, ${o.address?.suburb}`}</b>, on {o.scheduledLabel}.
                  </p>
                  <p>{PAY[o.paymentStatus] ?? o.paymentStatus}.</p>
                  <p style={{ fontSize: '.9rem' }}>This page updates by itself.</p>
                  {o.status === 'COMPLETED' && (
                    <p>
                      <Link className="btn btn-red" to={`/reviews?order=${publicId}&t=${encodeURIComponent(t)}`}>
                        Leave a review
                      </Link>
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
          {o && (
            <div className="hours" style={{ color: 'var(--white)' }}>
              <h3>Your order</h3>
              <table>
                <tbody>
                  {o.items.map((i, k) => (
                    <tr key={k}>
                      <td>
                        {i.qty} × {i.name}
                        {(i.variation || i.options.length > 0) && <div style={{ fontSize: '.85rem', opacity: 0.7 }}>{[i.variation, ...i.options].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td>{money(i.lineTotalCents)}</td>
                    </tr>
                  ))}
                  {o.discountCents > 0 && (
                    <tr>
                      <td>Discount {o.couponCode}</td>
                      <td>−{money(o.discountCents)}</td>
                    </tr>
                  )}
                  {o.deliveryFeeCents > 0 && (
                    <tr>
                      <td>Delivery</td>
                      <td>{money(o.deliveryFeeCents)}</td>
                    </tr>
                  )}
                  <tr className="today">
                    <td>Total</td>
                    <td>{money(o.totalCents)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="note">GST included {money(o.gstCents)}</p>
            </div>
          )}
        </div>
      </section>
    </InfoLayout>
  );
}

export function MyOrdersPage() {
  const [list, setList] = useState(savedOrders);
  return (
    <InfoLayout>
      <PageHero eyebrow="Order history" title="Your orders" intro="Orders placed on this device. Tap one to see its status." />
      <section className="sec band">
        <div className="inner" style={{ maxWidth: 760 }}>
          {list.length === 0 ? (
            <div className="prose">
              <p>No orders on this device yet.</p>
              <p>
                <Link className="btn btn-red" to="/menu">
                  <Icon id="i-bag" />
                  Start an order
                </Link>
              </p>
            </div>
          ) : (
            <div className="specials" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
              {list.map((o) => (
                <Link key={o.publicId} to={`/order/${o.publicId}?t=${encodeURIComponent(o.token)}`} className="special" style={{ textDecoration: 'none' }}>
                  <h3>Order {o.number}</h3>
                  <p>{new Date(o.createdAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  <span className="pr">{money(o.totalCents)}</span>
                </Link>
              ))}
              <p style={{ marginTop: 16 }}>
                <button className="btn btn-dark" type="button" onClick={() => (forgetOrders(), setList([]))}>
                  Forget these orders on this device
                </button>
              </p>
            </div>
          )}
        </div>
      </section>
    </InfoLayout>
  );
}
