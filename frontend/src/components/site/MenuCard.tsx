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

const noneLabel = (g: OptionGroup) => `No ${g.name.toLowerCase()}`;
const isMulti = (g: OptionGroup) => g.maxSelect > 1;
/** Long add-on lists start folded so cards stay readable. */
const FOLD_AFTER = 6;

export function MenuCard({ item, categoryName }: { item: PublicItem; categoryName: string }) {
  const lines = useCart();
  const defaultVar = item.variations.find((v) => v.isDefault)?.id;
  const [variation, setVariation] = useState(defaultVar);
  // Single-choice groups: a select (required ones preselect the first available choice).
  // Multi-choice groups (extras, toppings): checkboxes on the card, with their prices.
  const [picks, setPicks] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      item.optionGroups.map((g) => {
        const first = g.choices.find((c) => c.isAvailable)?.id;
        return [g.id, !isMulti(g) && g.minSelect > 0 && first ? [first] : []];
      }),
    ),
  );
  const qty = lines.filter((l) => l.itemId === item.id).reduce((n, l) => n + l.qty, 0);
  const simple = !item.variations.length && !item.optionGroups.length;
  const choiceIds = Object.values(picks).flat();
  const vPrice = item.variations.find((v) => v.id === variation)?.priceCents ?? item.priceCents;
  const extra = item.optionGroups.flatMap((g) => g.choices).filter((c) => choiceIds.includes(c.id)).reduce((a, c) => a + c.priceCents, 0);
  const missing = item.optionGroups.some((g) => (picks[g.id]?.length ?? 0) < g.minSelect);
  const toggle = (g: OptionGroup, id: string, on: boolean) =>
    setPicks((p) => {
      const cur = p[g.id] ?? [];
      return { ...p, [g.id]: on ? (cur.length < g.maxSelect ? [...cur, id] : cur) : cur.filter((x) => x !== id) };
    });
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
      {item.optionGroups.map((g) =>
        isMulti(g) ? (
          <details key={g.id} className="addons" open={g.choices.length <= FOLD_AFTER}>
            <summary>
              {g.name}
              <small>
                {' '}
                {g.minSelect ? `pick ${g.minSelect}–${g.maxSelect}` : `optional, up to ${g.maxSelect}`}
                {picks[g.id]?.length ? ` · ${picks[g.id]!.length} chosen` : ''}
              </small>
            </summary>
            <ul>
              {g.choices.map((c) => {
                const on = !!picks[g.id]?.includes(c.id);
                const full = (picks[g.id]?.length ?? 0) >= g.maxSelect;
                return (
                  <li key={c.id}>
                    <label className={!c.isAvailable ? 'off' : undefined}>
                      <input type="checkbox" checked={on} disabled={!c.isAvailable || (!on && full)} onChange={(e) => toggle(g, c.id, e.target.checked)} />
                      <span>{c.name}</span>
                      <em>{!c.isAvailable ? 'unavailable' : c.priceCents ? `+${money(c.priceCents)}` : ''}</em>
                    </label>
                  </li>
                );
              })}
            </ul>
          </details>
        ) : (
          <select
            key={g.id}
            aria-label={`${item.name} ${g.name.toLowerCase()}`}
            value={picks[g.id]?.[0] ?? ''}
            onChange={(e) => setPicks((p) => ({ ...p, [g.id]: e.target.value ? [e.target.value] : [] }))}
          >
            {g.minSelect === 0 && <option value="">{noneLabel(g)}</option>}
            {g.choices.map((c) => (
              <option key={c.id} value={c.id} disabled={!c.isAvailable}>
                {c.name}
                {c.priceCents ? ` +${money(c.priceCents)}` : ''}
                {!c.isAvailable ? ' (unavailable)' : ''}
              </option>
            ))}
          </select>
        ),
      )}

      <div className="bot">
        <span className="pr">{money(vPrice + extra)}</span>
        <span className="ctl">
          {!item.isAvailable ? (
            <button className="add" type="button" disabled aria-disabled="true">
              Sold out
            </button>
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
            <button className="add" type="button" disabled={missing} title={missing ? 'Choose your options first' : undefined} onClick={() => cart.add(item.id, variation, choiceIds)}>
              <Icon id="i-plus" />
              {qty ? `Add (${qty})` : 'Add'}
            </button>
          )}
        </span>
      </div>
    </article>
  );
}
