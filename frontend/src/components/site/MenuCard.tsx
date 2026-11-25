import { useState } from 'react';
import { Link } from 'react-router';
import { cart, lineKey, useCart } from '../../stores/cart';
import type { OptionGroup, PublicItem } from '../../types/public';
import { money } from '../../utils/money';
import { Icon } from './Sprite';

/** Placeholder art until real dish photos are uploaded (same rules as the original look()). */
export function look(name: string, cat: string): [string, string] {
  const n = name.toLowerCase();
  if (/fish|calamari|seafood|fisherman|salmon|frutti/.test(n)) return ['t-fish', 'd-fish'];
  if (/burger/.test(n)) return ['t-burger', 'd-burger'];
  if (/egg|hash brown|hollandaise/.test(n)) return ['t-egg', 'd-egg'];
  if (/chips|fries/.test(n)) return ['t-side', 'd-fries'];
  if (/salad|spinach|avocado/.test(n)) return ['t-salad', 'd-leaf'];
  if (cat === 'Pasta' || /carbonara|boscaiola|pesto|pasta|rosa/.test(n)) return ['t-pasta', 'd-pasta'];
  if (cat === 'Drinks') return ['t-drink', 'd-shake'];
  if (cat === 'Sides') return ['t-side', 'd-plate'];
  return ['t-special', 'd-plate'];
}

export function Photo({ item, cat }: { item: PublicItem; cat: string }) {
  if (item.image) {
    return (
      <div className="ph">
        <img src={item.image.url} alt={item.image.alt} loading="lazy" />
      </div>
    );
  }
  void cat;
  return <LogoFallback />;
}

/** No dish photo yet: show the restaurant logo on the cream panel (same frame as a photo). */
export function LogoFallback() {
  return (
    <div className="ph dummy" aria-hidden="true" style={{ background: 'var(--cream)' }}>
      <img
        src="/media/logo-160.png"
        alt=""
        loading="lazy"
        style={{ position: 'relative', inset: 'auto', width: '38%', height: 'auto', maxWidth: 140, maxHeight: '70%', objectFit: 'contain', borderRadius: '50%' }}
      />
    </div>
  );
}

/** Single-choice groups render as a select right on the card, like the original. */
const inlineable = (i: PublicItem) => i.optionGroups.every((g) => g.maxSelect === 1);
const noneLabel = (g: OptionGroup) => `No ${g.name.toLowerCase()}`;

export function MenuCard({ item, categoryName }: { item: PublicItem; categoryName: string }) {
  const lines = useCart();
  const defaultVar = item.variations.find((v) => v.isDefault)?.id;
  const [variation, setVariation] = useState(defaultVar);
  const [picks, setPicks] = useState<Record<string, string>>(() =>
    Object.fromEntries(item.optionGroups.filter((g) => g.minSelect > 0).map((g) => [g.id, g.choices.find((c) => c.isAvailable)?.id ?? ''])),
  );
  const qty = lines.filter((l) => l.itemId === item.id).reduce((n, l) => n + l.qty, 0);
  const simple = !item.variations.length && !item.optionGroups.length;
  const choiceIds = Object.values(picks).filter(Boolean);
  const vPrice = item.variations.find((v) => v.id === variation)?.priceCents ?? item.priceCents;
  const extra = item.optionGroups.flatMap((g) => g.choices).filter((c) => choiceIds.includes(c.id)).reduce((a, c) => a + c.priceCents, 0);
  const tagClass = (b: string) => (/vegetarian|vegan/i.test(b) ? 'badge veg' : 'badge');

  return (
    <article className={`card${qty ? ' in-cart' : ''}`}>
      <Link to={`/menu/${item.slug}`} aria-label={`${item.name} details`} tabIndex={-1}>
        <Photo item={item} cat={categoryName} />
      </Link>
      <div className="top">
        <h3>
          <Link to={`/menu/${item.slug}`} style={{ textDecoration: 'none' }}>
            {item.name}
          </Link>
        </h3>
        {item.badges[0] && <span className={tagClass(item.badges[0])}>{item.badges[0]}</span>}
      </div>
      {item.description && <p>{item.description}</p>}

      {item.variations.length > 0 && (
        <select aria-label={`${item.name} size`} value={variation} onChange={(e) => setVariation(e.target.value)}>
          {item.variations.map((v) => (
            <option key={v.id} value={v.id} disabled={!v.isAvailable}>
              {v.name} · {money(v.priceCents)}
              {!v.isAvailable ? ' (sold out)' : ''}
            </option>
          ))}
        </select>
      )}
      {inlineable(item) &&
        item.optionGroups.map((g) => (
          <select key={g.id} aria-label={`${item.name} ${g.name.toLowerCase()}`} value={picks[g.id] ?? ''} onChange={(e) => setPicks((p) => ({ ...p, [g.id]: e.target.value }))}>
            {g.minSelect === 0 && <option value="">{noneLabel(g)}</option>}
            {g.choices.map((c) => (
              <option key={c.id} value={c.id} disabled={!c.isAvailable}>
                {c.name}
                {c.priceCents ? ` +${money(c.priceCents)}` : ''}
                {!c.isAvailable ? ' (unavailable)' : ''}
              </option>
            ))}
          </select>
        ))}

      <div className="bot">
        <span className="pr">{money(vPrice + extra)}</span>
        <span className="ctl">
          {!item.isAvailable ? (
            <button className="add" type="button" disabled aria-disabled="true">
              Sold out
            </button>
          ) : !inlineable(item) ? (
            <Link className="add" to={`/menu/${item.slug}`}>
              Choose
            </Link>
          ) : qty && simple ? (
            <span className="stepper">
              <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => cart.change(lineKey(item.id, undefined, []), -1)}>
                −
              </button>
              <span>{qty}</span>
              <button type="button" aria-label={`Add one ${item.name}`} onClick={() => cart.add(item.id, undefined, [])}>
                +
              </button>
            </span>
          ) : (
            <button className="add" type="button" onClick={() => cart.add(item.id, variation, choiceIds)}>
              <Icon id="i-plus" />
              {qty ? `Add (${qty})` : 'Add'}
            </button>
          )}
        </span>
      </div>
    </article>
  );
}
