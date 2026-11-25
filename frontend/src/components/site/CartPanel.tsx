import { useEffect } from 'react';
import { useItemIndex } from '../../hooks/usePublic';
import { telHref } from '../../layouts/SiteLayout';
import { cart, useCart } from '../../stores/cart';
import type { SiteSettings } from '../../types/public';
import { money } from '../../utils/money';
import { Icon } from './Sprite';

/** The order panel from original-ui/menu.html (sticky on desktop, bottom sheet on phones). */
export function CartPanel({
  open,
  onClose,
  orderingOn,
  settings,
}: {
  open: boolean;
  onClose: () => void;
  orderingOn: boolean;
  settings?: SiteSettings;
}) {
  const lines = useCart();
  const { index, ready } = useItemIndex();

  const priced = lines.map((l) => {
    const i = index.get(l.itemId);
    if (!i) return { l, i: undefined, unit: 0, labels: [] as string[] };
    const v = i.variations.find((x) => x.id === l.variationId);
    const choices = i.optionGroups.flatMap((g) => g.choices).filter((c) => l.choiceIds.includes(c.id));
    const unit = (v?.priceCents ?? i.priceCents) + choices.reduce((a, c) => a + c.priceCents, 0);
    return { l, i, unit, labels: [v?.name, ...choices.map((c) => c.name)].filter(Boolean) as string[] };
  });
  // Drop lines whose item left the menu.
  const stale = ready ? priced.filter((p) => !p.i).map((p) => p.l.key) : [];
  useEffect(() => stale.forEach((k) => cart.remove(k)), [stale.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const subtotal = priced.reduce((s, p) => s + p.unit * p.l.qty, 0);

  return (
    <aside className={`panel${open ? ' open' : ''}`} id="panel" aria-labelledby="panelTitle">
      <div className="panel-head">
        <h2 id="panelTitle">Your order</h2>
        <button className="close-sheet" type="button" aria-label="Close order" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="panel-body">
        {!lines.length ? (
          <div className="empty">
            <Icon id="i-bag" />
            <p>
              <b>Your order is empty</b>
            </p>
            <p>Add something tasty from the menu to get started.</p>
          </div>
        ) : (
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
            ))
        )}
      </div>
      <div className="panel-foot">
        <div className="totals">
          <div>
            <span>Subtotal</span>
            <span>{money(subtotal)}</span>
          </div>
          <div>
            <span>GST included</span>
            <span>{money(Math.round(subtotal / 11))}</span>
          </div>
          <div className="grand">
            <span>Total</span>
            <span>{money(subtotal)}</span>
          </div>
        </div>
        {orderingOn ? (
          <button className="btn btn-red" type="button" disabled={!lines.length}>
            Checkout · {money(subtotal)}
          </button>
        ) : (
          <>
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
        )}
      </div>
    </aside>
  );
}
