import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/site/Sprite';
import { CartPanel } from '../components/site/CartPanel';
import { MenuCard } from '../components/site/MenuCard';
import { useHours, useItemIndex, useMenu, useSettings } from '../hooks/usePublic';
import { fmtMin } from '../utils/hours';
import { SiteLayout, telHref } from '../layouts/SiteLayout';
import { useCart } from '../stores/cart';
import { money } from '../utils/money';
import '../styles/menu.css';
import '../styles/menu-extra.css';

/** Lower-case, accents stripped (so "saute" finds "sautéed"). */
const norm = (t: string) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Port of original-ui/menu.html: order hero, sticky category bar with scroll-spy, item grid, order panel / bottom sheet. */
export function MenuPage() {
  const menu = useMenu();
  const { data: s } = useSettings();
  const lines = useCart();
  const { data: hours } = useHours();
  const st = hours?.status;
  const { index } = useItemIndex();
  const [sheet, setSheet] = useState(false);
  const [active, setActive] = useState<string>('');
  const catbar = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const spyPausedUntil = useRef(0);
  const goTo = (e: React.MouseEvent, slug: string) => {
    const el = document.getElementById(slug);
    if (!el) return;
    e.preventDefault();
    setActive(slug);
    spyPausedUntil.current = Date.now() + 1200; // don't let sections passed on the way flip the tab
    el.scrollIntoView({ block: 'start' });
    history.replaceState(null, '', `#${slug}`);
  };

  // Popular is a virtual first section built from featured items, as in the original page.
  const sections = useMemo(() => {
    const cats = menu.data?.categories ?? [];
    const featured = cats.flatMap((c) => c.items.filter((i) => i.isFeatured)).sort((a, b) => a.featuredSort - b.featuredSort);
    const list = cats.map((c) => ({ slug: c.slug, name: c.name, items: c.items }));
    return featured.length ? [{ slug: 'popular', name: 'Popular', items: featured }, ...list] : list;
  }, [menu.data]);

  // Search: every word must start a word in the dish name, description, section or add-on names.
  const query = norm(q).trim();
  const words = query ? query.split(/\s+/) : [];
  const shown = useMemo(() => {
    const words = query ? query.split(/\s+/) : [];
    if (!words.length) return sections;
    return sections
      .filter((c) => c.slug !== 'popular') // avoid listing featured dishes twice
      .map((c) => ({
        ...c,
        items: c.items.filter((i) => {
          const hay = norm([i.name, i.description, c.name, ...i.badges, ...i.optionGroups.flatMap((g) => [g.name, ...g.choices.map((x) => x.name)])].join(' '))
            .split(/[^\p{L}\p{N}]+/u);
          // word starts, so "latte" doesn't find "platter"
          return words.every((w) => hay.some((t) => t.startsWith(w)));
        }),
      }))
      .filter((c) => c.items.length);
  }, [sections, query]);
  const found = shown.reduce((n, c) => n + c.items.length, 0);

  useEffect(() => {
    if (!sections.length) return;
    setActive((a) => a || sections[0]!.slug);
    const io = new IntersectionObserver(
      (entries) => entries.forEach((en) => en.isIntersecting && Date.now() > spyPausedUntil.current && setActive(en.target.id)),
      { rootMargin: '-160px 0px -60% 0px' },
    );
    document.querySelectorAll('.cat-sec').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [shown]);
  useEffect(() => {
    // Keep the active tab visible by scrolling the tab bar sideways only. (scrollIntoView here also
    // scrolled the page, which cancelled the jump to a section when a tab was clicked.)
    const bar = catbar.current;
    const a = bar?.querySelector<HTMLElement>('a.on');
    if (bar && a && (a.offsetLeft < bar.scrollLeft || a.offsetLeft + a.offsetWidth > bar.scrollLeft + bar.clientWidth)) {
      bar.scrollTo({ left: a.offsetLeft - 16, behavior: 'smooth' });
    }
  }, [active]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const count = lines.reduce((n, l) => n + l.qty, 0);
  const subtotal = lines.reduce((sum, l) => {
    const i = index.get(l.itemId);
    if (!i) return sum;
    const base = l.variationId ? (i.variations.find((v) => v.id === l.variationId)?.priceCents ?? i.priceCents) : i.priceCents;
    const extras = i.optionGroups.flatMap((g) => g.choices).filter((c) => l.choiceIds.includes(c.id)).reduce((a, c) => a + c.priceCents, 0);
    return sum + (base + extras) * l.qty;
  }, 0);

  const orderingOn = !!s?.ordering.enabled;
  const modeLabel = s?.ordering.deliveryEnabled && s.ordering.pickupEnabled ? 'Pickup or delivery' : s?.ordering.deliveryEnabled ? 'Delivery' : 'Pickup only';

  return (
    <SiteLayout
      page="menu"
      navExtra={
        <button
          className="cart-btn"
          type="button"
          aria-label="View your order"
          onClick={() => (matchMedia('(max-width:980px)').matches ? setSheet(true) : document.getElementById('panel')?.scrollIntoView({ block: 'nearest' }))}
        >
          <Icon id="i-bag" />
          <span className="lbl">Your order</span>
          <span className="count">{count}</span>
        </button>
      }
    >
      <div className="ohero band">
        <div className="inner">
          <div>
            <div className="script">Fresh to order</div>
            <h1>Menu &amp; order</h1>
            <p>
              Choose your food, pick a time, and collect it hot from {s?.address.line1 ?? 'the café'}. Gluten-free, vegetarian and
              dairy-free options available, just add a note.
            </p>
          </div>
          <div className="pick">
            {st && (
              <span className={`chip${st.open ? '' : ' closed'}`} id="openChip">
                <span className="dot" />
                <span>{st.open && st.closesAt !== undefined ? `Open now · until ${fmtMin(st.closesAt)}` : 'Closed now · order ahead for later'}</span>
              </span>
            )}
            <span className="chip">
              <Icon id="i-bag" />
              {modeLabel}
            </span>
            {s && (
              <span className="chip">
                <Icon id="i-pin" />
                {s.address.line1}, {s.address.suburb}
              </span>
            )}
          </div>
        </div>
      </div>

      {s && !orderingOn && (
        <div className="notice band" role="note">
          <div className="inner">
            <b>Online ordering isn't open yet.</b>
            <span>Browse the menu here. To order today, use</span>
            {s.externalOrderingUrl ? (
              <a href={s.externalOrderingUrl} target="_blank" rel="noopener noreferrer">
                our current pickup ordering
              </a>
            ) : (
              <span>the counter</span>
            )}
            {s.phone && (
              <span>
                or call <a href={telHref(s.phone)}>{s.phone}</a>.
              </span>
            )}
          </div>
        </div>
      )}

      <nav className="catbar band" aria-label="Menu sections">
        <div className="inner" ref={catbar}>
          {shown.map((c) => (
            <a key={c.slug} href={`#${c.slug}`} className={active === c.slug ? 'on' : ''} onClick={(e) => goTo(e, c.slug)}>
              {c.name}
            </a>
          ))}
        </div>
      </nav>

      <div className="band">
        <div className="inner layout">
          <main id="menuList">
            <div className="msearch" role="search">
              <Icon id="i-search" />
              <input
                type="search"
                placeholder="Search the menu, e.g. chicken, latte, waffle"
                aria-label="Search the menu"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setQ('')}
              />
              {q && (
                <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
                  ×
                </button>
              )}
            </div>
            {words.length > 0 && !menu.isLoading && (
              <p className="msearch-note" aria-live="polite">
                {found ? `${found} ${found === 1 ? 'dish' : 'dishes'} match “${q.trim()}”` : `Nothing on the menu matches “${q.trim()}”. Try another word.`}
              </p>
            )}
            {menu.isLoading && <p className="empty">Loading the menu…</p>}
            {menu.isError && <p className="empty">The menu couldn't load. Please refresh the page{s?.phone ? ` or call ${s.phone}` : ''}.</p>}
            {shown.map((c) => (
              <section key={c.slug} className="cat-sec" id={c.slug} aria-labelledby={`h-${c.slug}`}>
                <div className="cat-head">
                  <h2 id={`h-${c.slug}`}>{c.name}</h2>
                  <small>{c.items.length} items</small>
                </div>
                <div className="grid">
                  {c.items.map((i) => (
                    <MenuCard key={`${c.slug}-${i.id}`} item={i} categoryName={c.name} />
                  ))}
                </div>
              </section>
            ))}
          </main>
          <CartPanel open={sheet} onClose={() => setSheet(false)} orderingOn={orderingOn} settings={s} />
        </div>
      </div>

      <div className={`scrim${sheet ? ' on' : ''}`} onClick={() => setSheet(false)} />
      <div className="mbar">
        <button className="btn btn-red" type="button" onClick={() => setSheet(true)}>
          <span>
            <span>{count === 1 ? '1 item' : `${count} items`}</span> · View order
          </span>
          <span>{money(subtotal)}</span>
        </button>
      </div>
    </SiteLayout>
  );
}
