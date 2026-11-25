import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Photo } from '../components/site/MenuCard';
import { Icon } from '../components/site/Sprite';
import { useMenuItem } from '../hooks/usePublic';
import { SiteLayout } from '../layouts/SiteLayout';
import { cart } from '../stores/cart';
import { money } from '../utils/money';
import '../styles/menu.css';

/** Product details: new page, built from the menu page's card, field and button styles. */
export function ProductPage() {
  const { slug = '' } = useParams();
  const q = useMenuItem(slug);
  const item = q.data;
  const [variation, setVariation] = useState<string>();
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  const v = item?.variations.find((x) => x.id === variation) ?? item?.variations.find((x) => x.isDefault);
  const chosen = Object.values(picks).flat();
  const unit = item
    ? (v?.priceCents ?? item.priceCents) + item.optionGroups.flatMap((g) => g.choices).filter((c) => chosen.includes(c.id)).reduce((a, c) => a + c.priceCents, 0)
    : 0;
  const missing = item?.optionGroups.filter((g) => (picks[g.id]?.length ?? 0) < g.minSelect) ?? [];

  const toggle = (gid: string, cid: string, max: number) =>
    setPicks((p) => {
      const cur = p[gid] ?? [];
      if (max === 1) return { ...p, [gid]: cur[0] === cid ? [] : [cid] };
      return { ...p, [gid]: cur.includes(cid) ? cur.filter((x) => x !== cid) : cur.length < max ? [...cur, cid] : cur };
    });

  return (
    <SiteLayout page="menu">
      <div className="ohero band">
        <div className="inner">
          <div>
            <div className="script">
              <Link to={item ? `/menu#${item.categorySlug}` : '/menu'} style={{ textDecoration: 'none' }}>
                ← {item?.categoryName ?? 'Menu'}
              </Link>
            </div>
            <h1>{item?.name ?? (q.isError ? 'Not found' : ' ')}</h1>
            {item?.description && <p>{item.description}</p>}
          </div>
        </div>
      </div>
      <div className="band">
        <div className="inner" style={{ maxWidth: 820, paddingBlock: '28px 80px' }}>
          {q.isError && (
            <div className="card">
              <p>That dish isn't on the menu right now.</p>
              <Link className="btn btn-red" to="/menu">
                Back to the menu
              </Link>
            </div>
          )}
          {item && (
            <article className="card" style={{ gap: 14 }}>
              <div style={{ maxWidth: 440, width: '100%', alignSelf: 'center' }}>
                <Photo item={item} cat={item.categoryName} />
              </div>
              <div className="top">
                <span className="pr" style={{ fontWeight: 850, fontSize: '1.4rem' }}>
                  {money(unit)}
                </span>
                {item.badges.map((b) => (
                  <span key={b} className={/vegetarian|vegan/i.test(b) ? 'badge veg' : 'badge'}>
                    {b}
                  </span>
                ))}
              </div>
              {item.dietary.length > 0 && <p>Suitable for: {item.dietary.join(', ')}.</p>}

              {item.variations.length > 0 && (
                <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend style={{ fontWeight: 750, marginBottom: 6 }}>Size</legend>
                  <div className="pay-opts">
                    {item.variations.map((x) => (
                      <label key={x.id} className="pay-opt">
                        <input type="radio" name="size" checked={v?.id === x.id} disabled={!x.isAvailable} onChange={() => setVariation(x.id)} />
                        <span>
                          <b>{x.name}</b>
                          <small>{x.isAvailable ? money(x.priceCents) : 'Sold out'}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {item.optionGroups.map((g) => (
                <fieldset key={g.id} className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend style={{ fontWeight: 750, marginBottom: 6 }}>
                    {g.name}{' '}
                    <small style={{ fontWeight: 500, color: 'var(--ink-2)' }}>
                      {g.minSelect > 0 ? `required${g.maxSelect > 1 ? `, up to ${g.maxSelect}` : ''}` : g.maxSelect > 1 ? `optional, up to ${g.maxSelect}` : 'optional'}
                    </small>
                  </legend>
                  <div className="pay-opts">
                    {g.choices.map((c) => (
                      <label key={c.id} className="pay-opt">
                        <input
                          type={g.maxSelect === 1 ? 'radio' : 'checkbox'}
                          name={`g-${g.id}`}
                          checked={picks[g.id]?.includes(c.id) ?? false}
                          disabled={!c.isAvailable}
                          onChange={() => toggle(g.id, c.id, g.maxSelect)}
                        />
                        <span>
                          <b>{c.name}</b>
                          <small>{!c.isAvailable ? 'Unavailable' : c.priceCents ? `+${money(c.priceCents)}` : 'No charge'}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}

              <div className="bot">
                <span className="stepper">
                  <button type="button" aria-label="One fewer" onClick={() => setQty((n) => Math.max(1, n - 1))}>
                    −
                  </button>
                  <span>{qty}</span>
                  <button type="button" aria-label="One more" onClick={() => setQty((n) => Math.min(50, n + 1))}>
                    +
                  </button>
                </span>
                <button
                  className="add"
                  type="button"
                  disabled={!item.isAvailable || missing.length > 0}
                  onClick={() => {
                    cart.add(item.id, v?.id, chosen, qty);
                    setAdded(true);
                  }}
                >
                  <Icon id="i-plus" />
                  {!item.isAvailable ? 'Sold out' : `Add ${qty} · ${money(unit * qty)}`}
                </button>
              </div>
              {missing.length > 0 && item.isAvailable && <p className="min-note">Choose {missing.map((g) => g.name.toLowerCase()).join(' and ')} first.</p>}
              {added && (
                <p role="status">
                  Added to your order. <Link to="/menu">Back to the menu</Link>
                </p>
              )}
            </article>
          )}
        </div>
      </div>
    </SiteLayout>
  );
}
