import { useMutation, useQuery } from '@tanstack/react-query';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useItemIndex } from '../../hooks/usePublic';
import { telHref } from '../../layouts/SiteLayout';
import { api, ApiError } from '../../services/api';
import { cart, useCart } from '../../stores/cart';
import { saveOrder } from '../../stores/orders';
import type { SiteSettings } from '../../types/public';
import { money } from '../../utils/money';
import { Icon } from './Sprite';

type Step = 'cart' | 'details' | 'pay' | 'done';
type Mode = 'pickup' | 'delivery';
interface SlotDay { date: string; label: string; times: { min: number; label: string }[] }
interface Quote { subtotalCents: number; discountCents: number; couponCode?: string; deliveryFeeCents: number; totalCents: number; gstCents: number; scheduledLabel: string }
interface Placed { number: string; publicId: string; token: string; totalCents: number; createdAt: string; scheduledLabel: string; clientSecret?: string; paymentStatus: string }

let stripePromise: Promise<Stripe | null> | null = null;
const getStripe = (pk: string) => (stripePromise ??= loadStripe(pk));

const phoneOk = (p: string) => /^(\+?61|0)4\d{8}$/.test(p.replace(/[\s()-]/g, '')) || /^\+\d{8,15}$/.test(p.replace(/[\s()-]/g, ''));

/** The order panel from original-ui/menu.html: Order → Details → Pay, now backed by the real API. */
export function CartPanel({ open, onClose, orderingOn, settings }: { open: boolean; onClose: () => void; orderingOn: boolean; settings?: SiteSettings }) {
  const lines = useCart();
  const { index, ready } = useItemIndex();
  const o = settings?.ordering;
  const [step, setStep] = useState<Step>('cart');
  const [mode, setMode] = useState<Mode>('pickup');
  const [d, setD] = useState({ name: '', phone: '', email: '', street: '', suburb: '', slot: '', notes: '', coupon: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pay, setPay] = useState<'in_store' | 'card'>('in_store');
  const [placed, setPlaced] = useState<Placed | null>(null);

  useEffect(() => {
    if (o && !o.pickupEnabled && o.deliveryEnabled) setMode('delivery');
  }, [o]);
  useEffect(() => {
    if (o?.deliverySuburbs.length && !d.suburb) setD((x) => ({ ...x, suburb: o.deliverySuburbs[0]!.name }));
  }, [o, d.suburb]);

  const priced = lines.map((l) => {
    const i = index.get(l.itemId);
    if (!i) return { l, i: undefined, unit: 0, labels: [] as string[] };
    const v = i.variations.find((x) => x.id === l.variationId);
    const choices = i.optionGroups.flatMap((g) => g.choices).filter((c) => l.choiceIds.includes(c.id));
    const unit = (v?.priceCents ?? i.priceCents) + choices.reduce((a, c) => a + c.priceCents, 0);
    return { l, i, unit, labels: [v?.name, ...choices.map((c) => c.name)].filter(Boolean) as string[] };
  });
  const stale = ready ? priced.filter((p) => !p.i).map((p) => p.l.key) : [];
  useEffect(() => stale.forEach((k) => cart.remove(k)), [stale.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const subtotal = priced.reduce((s, p) => s + p.unit * p.l.qty, 0);

  const slots = useQuery({
    queryKey: ['public', 'order-slots', mode],
    queryFn: () => api.get<{ days: SlotDay[]; card: boolean; publishableKey: string | null }>(`/api/orders/slots?fulfilment=${mode}`),
    enabled: orderingOn && step !== 'cart' && step !== 'done',
    refetchInterval: 60_000,
  });
  const slotOptions = useMemo(() => (slots.data?.days ?? []).flatMap((day) => day.times.map((t) => ({ value: `${day.date}|${t.min}`, label: `${day.label} · ${t.label}` }))), [slots.data]);
  useEffect(() => {
    if (slotOptions.length && !slotOptions.some((x) => x.value === d.slot)) setD((x) => ({ ...x, slot: slotOptions[0]!.value }));
  }, [slotOptions, d.slot]);

  const cardAvailable = !!slots.data?.card && !!slots.data.publishableKey;
  const payAtPickup = mode === 'pickup' && (o?.payAtPickup ?? true);
  useEffect(() => {
    if (!payAtPickup && cardAvailable) setPay('card');
    if (payAtPickup && !cardAvailable) setPay('in_store');
  }, [payAtPickup, cardAvailable]);

  const body = () => {
    const [date, min] = d.slot.split('|');
    return {
      lines: lines.map(({ itemId, variationId, choiceIds, qty }) => ({ itemId, ...(variationId ? { variationId } : {}), choiceIds, qty })),
      fulfilment: mode,
      slot: { date, min: Number(min) },
      ...(d.coupon.trim() ? { couponCode: d.coupon.trim() } : {}),
      ...(mode === 'delivery' ? { address: { street: d.street.trim(), suburb: d.suburb } } : {}),
      contact: { name: d.name.trim(), phone: d.phone.trim(), email: d.email.trim() },
      notes: d.notes.trim(),
    };
  };

  const quote = useMutation({ mutationFn: () => api.post<Quote>('/api/orders/quote', (({ contact: _c, notes: _n, ...b }) => b)(body())) });
  const place = useMutation({
    mutationFn: () => api.post<Placed>('/api/orders', { ...body(), paymentMethod: pay }),
    onSuccess: (p) => {
      saveOrder({ publicId: p.publicId, token: p.token, number: p.number, totalCents: p.totalCents, createdAt: p.createdAt });
      setPlaced(p);
      if (!p.clientSecret) {
        cart.clear();
        setStep('done');
      }
    },
  });

  function validateDetails() {
    const e: Record<string, string> = {};
    if (!d.name.trim()) e.name = 'Add a name so we know whose order it is.';
    if (!phoneOk(d.phone)) e.phone = 'Add an Australian mobile, like 0412 345 678, in case we need to reach you.';
    if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) e.email = 'Enter a valid email.';
    if (mode === 'delivery' && d.street.trim().length < 3) e.street = 'Add the street address for your delivery.';
    if (!d.slot) e.slot = 'No times available.';
    setErrs(e);
    return !Object.keys(e).length;
  }

  const stepClass = (s: string) => ((step === 'done' ? 'pay' : step) === s ? 'on' : '');
  const q = quote.data;
  const serverErr = (place.error ?? quote.error) as ApiError | null;

  const totals = (t: { sub: number; disc?: number; fee?: number; total: number; gst: number }) => (
    <div className="totals">
      <div>
        <span>Subtotal</span>
        <span>{money(t.sub)}</span>
      </div>
      {!!t.disc && (
        <div>
          <span>Discount{q?.couponCode ? ` (${q.couponCode})` : ''}</span>
          <span>−{money(t.disc)}</span>
        </div>
      )}
      {mode === 'delivery' && t.fee !== undefined && (
        <div>
          <span>Delivery</span>
          <span>{money(t.fee)}</span>
        </div>
      )}
      <div>
        <span>GST included</span>
        <span>{money(t.gst)}</span>
      </div>
      <div className="grand">
        <span>Total</span>
        <span>{money(t.total)}</span>
      </div>
    </div>
  );
  const estimate = totals({ sub: subtotal, total: subtotal, gst: Math.round(subtotal / 11) });
  const real = q ? totals({ sub: q.subtotalCents, disc: q.discountCents, fee: q.deliveryFeeCents, total: q.totalCents, gst: q.gstCents }) : estimate;

  return (
    <aside className={`panel${open ? ' open' : ''}`} id="panel" aria-labelledby="panelTitle">
      <div className="panel-head">
        <h2 id="panelTitle">Your order</h2>
        {orderingOn && (
          <div className="steps" aria-label="Checkout steps">
            <span className={stepClass('cart')}>Order</span>
            <span className={stepClass('details')}>Details</span>
            <span className={stepClass('pay')}>Pay</span>
          </div>
        )}
        <button className="close-sheet" type="button" aria-label="Close order" onClick={onClose}>
          ×
        </button>
      </div>

      {orderingOn && o?.pickupEnabled && o.deliveryEnabled && step !== 'done' && (
        <div className="mode" role="group" aria-label="Pickup or delivery">
          <button type="button" aria-pressed={mode === 'pickup'} onClick={() => (setMode('pickup'), quote.reset())}>
            Pickup<small>Ready in about {o.pickupLeadMin} min</small>
          </button>
          <button type="button" aria-pressed={mode === 'delivery'} onClick={() => (setMode('delivery'), quote.reset())}>
            Delivery<small>{o.deliveryFeeCents ? `${money(o.deliveryFeeCents)} fee` : 'Local suburbs'}</small>
          </button>
        </div>
      )}

      <div className="panel-body">
        {step === 'done' && placed && (
          <div className="done">
            <div className="tick">
              <Icon id="i-check" />
            </div>
            <h3>Order placed</h3>
            <p>
              Thanks{d.name ? `, ${d.name.split(' ')[0]}` : ''}.{' '}
              {mode === 'delivery'
                ? `We'll deliver to ${d.street}, ${d.suburb} ${`on ${placed.scheduledLabel}`}.`
                : `We'll have it ready for pickup ${`on ${placed.scheduledLabel}`}${settings ? ` at ${settings.address.line1}` : ''}.`}
            </p>
            <span className="ref">Order {placed.number}</span>
            <p>
              <Link to={`/order/${placed.publicId}?t=${placed.token}`}>Track your order</Link>
            </p>
          </div>
        )}

        {step !== 'done' && !lines.length && (
          <div className="empty">
            <Icon id="i-bag" />
            <p>
              <b>Your order is empty</b>
            </p>
            <p>Add something tasty from the menu to get started.</p>
          </div>
        )}

        {step === 'cart' &&
          priced
            .filter((p) => p.i)
            .map(({ l, i, unit, labels }) => (
              <div className="line" key={l.key}>
                <h4>{i!.name}</h4>
                <span className="lp">{money(unit * l.qty)}</span>
                {labels.length > 0 && <small>{labels.join(' · ')}</small>}
                <span className="stepper">
                  <button type="button" aria-label={`Remove one ${i!.name}`} onClick={() => cart.change(l.key, -1)}>
                    −
                  </button>
                  <span>{l.qty}</span>
                  <button type="button" aria-label={`Add one ${i!.name}`} onClick={() => cart.change(l.key, 1)} disabled={!i!.isAvailable}>
                    +
                  </button>
                </span>
              </div>
            ))}

        {step === 'details' && lines.length > 0 && (
          <>
            <div className="field">
              <label htmlFor="f-name">Name for the order</label>
              <input id="f-name" autoComplete="given-name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
              {errs.name && <span className="err">{errs.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="f-phone">Mobile number</label>
              <input id="f-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="04xx xxx xxx" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />
              {errs.phone && <span className="err">{errs.phone}</span>}
            </div>
            <div className="field">
              <label htmlFor="f-email">
                Email <small style={{ fontWeight: 500, color: 'var(--ink-2)' }}>(for your receipt, optional)</small>
              </label>
              <input id="f-email" type="email" autoComplete="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} />
              {errs.email && <span className="err">{errs.email}</span>}
            </div>
            {mode === 'delivery' && (
              <>
                <div className="field">
                  <label htmlFor="f-street">Delivery address</label>
                  <input id="f-street" autoComplete="street-address" placeholder="Street number and name, unit" value={d.street} onChange={(e) => setD({ ...d, street: e.target.value })} />
                  {errs.street && <span className="err">{errs.street}</span>}
                </div>
                <div className="field">
                  <label htmlFor="f-suburb">Suburb</label>
                  <select id="f-suburb" value={d.suburb} onChange={(e) => setD({ ...d, suburb: e.target.value })}>
                    {o?.deliverySuburbs.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} {s.postcode}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div className="field">
              <label htmlFor="f-time">{mode === 'delivery' ? 'Delivery time' : 'Pickup time'}</label>
              <select id="f-time" value={d.slot} onChange={(e) => setD({ ...d, slot: e.target.value })}>
                {slotOptions.length ? slotOptions.map((x) => <option key={x.value} value={x.value}>{x.label}</option>) : <option value="">{slots.isLoading ? 'Loading times…' : `No ${mode} times available`}</option>}
              </select>
              {errs.slot && <span className="err">{errs.slot}</span>}
            </div>
            <div className="field">
              <label htmlFor="f-note">
                Notes for the kitchen <small style={{ fontWeight: 500, color: 'var(--ink-2)' }}>(optional)</small>
              </label>
              <textarea id="f-note" maxLength={500} placeholder={mode === 'delivery' ? 'Allergies, gate code, leave at the door…' : 'Allergies, gluten-free, no onion…'} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="f-coupon">
                Discount code <small style={{ fontWeight: 500, color: 'var(--ink-2)' }}>(optional)</small>
              </label>
              <input id="f-coupon" autoComplete="off" value={d.coupon} onChange={(e) => setD({ ...d, coupon: e.target.value.toUpperCase() })} />
            </div>
          </>
        )}

        {step === 'pay' && (
          <>
            <div className="summary-mini">
              <b>
                {d.name} · {d.phone}
              </b>
              <span>{mode === 'delivery' ? `Delivery ${q?.scheduledLabel ?? ''} · ${d.street}, ${d.suburb}` : `Pickup ${q?.scheduledLabel ?? ''}${settings ? ` · ${settings.address.line1}, ${settings.address.suburb}` : ''}`}</span>
              <span>
                {lines.reduce((n, l) => n + l.qty, 0)} item{lines.reduce((n, l) => n + l.qty, 0) === 1 ? '' : 's'}
              </span>
            </div>
            {!placed?.clientSecret && (
              <div className="pay-opts" role="radiogroup" aria-label="Payment method">
                {cardAvailable && (
                  <label className="pay-opt">
                    <input type="radio" name="pay" value="card" checked={pay === 'card'} onChange={() => setPay('card')} />
                    <span>
                      <b>Pay now by card</b>
                      <small>Visa, Mastercard, Amex, Apple Pay, Google Pay</small>
                    </span>
                    <span className="logo-pay">CARD</span>
                  </label>
                )}
                {payAtPickup && (
                  <label className="pay-opt">
                    <input type="radio" name="pay" value="in_store" checked={pay === 'in_store'} onChange={() => setPay('in_store')} />
                    <span>
                      <b>Pay at pickup</b>
                      <small>Card or cash at the counter</small>
                    </span>
                    <span className="logo-pay">IN STORE</span>
                  </label>
                )}
                {!cardAvailable && !payAtPickup && <div className="min-note">Delivery needs card payment, which isn't set up yet. Please choose pickup.</div>}
              </div>
            )}
            {placed?.clientSecret && slots.data?.publishableKey && (
              <Elements stripe={getStripe(slots.data.publishableKey)} options={{ clientSecret: placed.clientSecret, appearance: { variables: { colorPrimary: '#D00020', fontFamily: 'Archivo, system-ui, sans-serif', borderRadius: '8px' } } }}>
                <CardForm placed={placed} />
              </Elements>
            )}
          </>
        )}
      </div>

      <div className="panel-foot">
        {serverErr && step !== 'cart' && <div className="min-note" role="alert">{serverErr instanceof ApiError ? serverErr.message : 'Something went wrong. Please try again.'}</div>}
        {step === 'done' ? (
          <button className="btn btn-plain" type="button" onClick={() => (setStep('cart'), setPlaced(null), quote.reset(), place.reset())}>
            Start a new order
          </button>
        ) : !orderingOn ? (
          <>
            {estimate}
            <div className="min-note">
              Online checkout opens soon.
              {settings?.externalOrderingUrl && (
                <>
                  {' '}
                  Order now through{' '}
                  <a href={settings.externalOrderingUrl} target="_blank" rel="noopener noreferrer">
                    our current pickup ordering
                  </a>
                </>
              )}
              {settings?.phone && (
                <>
                  {' '}
                  or call <a href={telHref(settings.phone)}>{settings.phone}</a>
                </>
              )}
              .
            </div>
            <button className="btn btn-red" type="button" disabled>
              Checkout
            </button>
          </>
        ) : step === 'cart' ? (
          <>
            {estimate}
            {mode === 'delivery' && o && subtotal < o.deliveryMinCents ? (
              <>
                <div className="min-note">
                  Delivery orders start at {money(o.deliveryMinCents)}. Add {money(o.deliveryMinCents - subtotal)} more, or switch to pickup.
                </div>
                <button className="btn btn-red" type="button" disabled>
                  Checkout · {money(subtotal)}
                </button>
              </>
            ) : (
              <button className="btn btn-red" type="button" disabled={!lines.length} onClick={() => setStep('details')}>
                Checkout · {money(subtotal)}
              </button>
            )}
          </>
        ) : step === 'details' ? (
          <>
            {real}
            <div className="row-btns">
              <button className="btn btn-plain" type="button" onClick={() => setStep('cart')}>
                Back
              </button>
              <button
                className="btn btn-red"
                type="button"
                disabled={quote.isPending || !lines.length}
                onClick={() => validateDetails() && quote.mutate(undefined, { onSuccess: () => setStep('pay') })}
              >
                Continue to pay
              </button>
            </div>
          </>
        ) : (
          <>
            {real}
            {!placed?.clientSecret && (
              <div className="row-btns">
                <button className="btn btn-plain" type="button" onClick={() => (setStep('details'), place.reset())}>
                  Back
                </button>
                <button className="btn btn-red" type="button" disabled={place.isPending || (!cardAvailable && !payAtPickup)} onClick={() => place.mutate()}>
                  {pay === 'card' ? 'Continue to card' : `Place order · ${money(q?.totalCents ?? subtotal)}`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function CardForm({ placed }: { placed: Placed }) {
  const stripe = useStripe();
  const elements = useElements();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const returnUrl = `${location.origin}/order/${placed.publicId}?t=${encodeURIComponent(placed.token)}`;
  return (
    <form
      style={{ marginTop: 16 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stripe || !elements) return;
        setBusy(true);
        setErr(null);
        const r = await stripe.confirmPayment({ elements, confirmParams: { return_url: returnUrl } });
        // Only reached on an immediate error; success redirects to the tracking page.
        if (r.error) setErr(r.error.message ?? 'Payment failed.');
        else cart.clear();
        setBusy(false);
      }}
    >
      <PaymentElement />
      {err && <div className="min-note" role="alert" style={{ marginTop: 10 }}>{err}</div>}
      <button className="btn btn-red" style={{ width: '100%', marginTop: 14 }} disabled={!stripe || busy}>
        {busy ? 'Paying…' : `Pay ${money(placed.totalCents)}`}
      </button>
      <p style={{ fontSize: '.8rem', color: 'var(--ink-2)', marginTop: 8 }}>Order {placed.number} is held for you while you pay. Card details go straight to Stripe.</p>
    </form>
  );
}
