import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { Icon, Sprite } from '../components/site/Sprite';
import { useHours, useSettings } from '../hooks/usePublic';
import { weekSummary } from '../utils/hours';
import type { SiteSettings } from '../types/public';

export const addressLine = (s?: SiteSettings) =>
  s ? [s.address.line1, `${s.address.suburb} ${s.address.state} ${s.address.postcode}`.trim()].filter(Boolean).join(', ') : '';
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** Main navigation: same entries as the original, plus the new pages. */
const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/#popular', label: 'Popular' },
  { to: '/#specials', label: 'Specials' },
  { to: '/menu', label: 'Menu' },
  { to: '/#visit', label: 'Visit' },
];

/**
 * Top bar + sticky dark nav + footer, markup copied from original-ui. `page` picks the scoped
 * stylesheet wrapper (pg-home / pg-menu) so each page keeps its original CSS exactly.
 */
export function SiteLayout({
  page,
  brand,
  footMark,
  navExtra,
  topbarHours,
  footerExtra,
  children,
}: {
  page: 'home' | 'menu';
  brand?: ReactNode;
  footMark?: ReactNode;
  navExtra?: ReactNode;
  topbarHours?: string;
  footerExtra?: ReactNode;
  children: ReactNode;
}) {
  const { data: s } = useSettings();
  const { data: hours } = useHours();
  const hoursText = topbarHours ?? (hours ? weekSummary(hours.weekly) : '');
  const [drawer, setDrawer] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const loc = useLocation();
  useEffect(() => setDrawer(false), [loc.pathname, loc.hash]);
  // New page without an anchor: start at the top.
  useEffect(() => {
    if (!loc.hash) scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  // In-page anchors such as /#visit: scroll once the section has rendered.
  useEffect(() => {
    if (!loc.hash) return;
    let tries = 0;
    const t = setInterval(() => {
      const el = document.getElementById(decodeURIComponent(loc.hash.slice(1)));
      if (el || ++tries > 30) {
        clearInterval(t);
        el?.scrollIntoView();
      }
    }, 100);
    return () => clearInterval(t);
  }, [loc.pathname, loc.hash]);
  useEffect(() => {
    const on = () => setScrolled(scrollY > 40);
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  const addr = addressLine(s);
  const socials = s ? Object.entries(s.socials).filter(([, v]) => v) : [];

  return (
    <div className={`pg-${page}`}>
      <Sprite />
      <div className="topbar band">
        <div className="inner">
          <div className="bits">
            {addr && (
              <span>
                <Icon id="i-pin" />
                {addr}
              </span>
            )}
            {hoursText && (
              <span className="hide-sm">
                <Icon id="i-clock" />
                {hoursText}
              </span>
            )}
          </div>
          {s?.phone && (
            <a href={telHref(s.phone)} style={{ textDecoration: 'none' }}>
              <span>
                <Icon id="i-phone" />
                {s.phone}
              </span>
            </a>
          )}
        </div>
      </div>

      <header className={`nav band${scrolled ? ' scrolled' : ''}`} id="nav">
        <div className="inner">
          {brand ?? (
            <Link className="brand" to="/" aria-label={`${s?.shortName || 'Home'} home`}>
              <img src="/media/logo-160.png" alt={s?.shortName ?? ''} width={58} height={58} />
            </Link>
          )}
          <ul className="links">
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink to={n.to} end={n.end}>
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
          {s?.phone && (
            <div className="nav-call">
              <span className="ic">
                <Icon id="i-phone" />
              </span>
              <span>
                Call us<b>{s.phone}</b>
              </span>
            </div>
          )}
          {navExtra}
          <button className="menu-toggle" type="button" aria-expanded={drawer} aria-controls="drawer" aria-label="Open menu" onClick={() => setDrawer((d) => !d)}>
            <svg width="28" height="28" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M4 8h18M4 13h18M4 18h12" />
            </svg>
          </button>
        </div>
        <nav className="drawer" id="drawer" hidden={!drawer} aria-label="Mobile">
          {NAV.map((n) => (
            <Link key={n.to} to={n.to}>
              {n.label}
            </Link>
          ))}
          {s?.reservations.enabled && <Link to="/reserve">Book a table</Link>}
          <Link to="/offers">Offers</Link>
          <Link to="/reviews">Reviews</Link>
          <Link to="/about">About</Link>
          <Link to="/gallery">Gallery</Link>
          <Link to="/contact">Contact</Link>
          <Link className="btn btn-red" to="/menu">
            Order online
          </Link>
        </nav>
      </header>

      {children}

      <footer className="band">
        <div className="inner">
          <div className="top">
            <div className="foot-brand">
              <div className="mark">{footMark ?? <img src="/media/logo-160.png" alt="" width={70} height={70} />}</div>
              <p>{s?.tagline}</p>
            </div>
            <div>
              <h4>Explore</h4>
              <ul>
                <li><Link to="/">Home</Link></li>
                <li><Link to="/menu">Menu &amp; order</Link></li>
                <li><Link to="/#specials">Specials</Link></li>
                <li><Link to="/#visit">Visit</Link></li>
                {s?.reservations.enabled && <li><Link to="/reserve">Book a table</Link></li>}
                {s?.ordering.enabled && <li><Link to="/orders">Your orders</Link></li>}
                <li><Link to="/offers">Offers</Link></li>
                <li><Link to="/reviews">Reviews</Link></li>
                <li><Link to="/about">About</Link></li>
                <li><Link to="/gallery">Gallery</Link></li>
                <li><Link to="/contact">Contact</Link></li>
              </ul>
            </div>
            <div>
              <h4>Visit</h4>
              <ul>
                {s?.address.line1 && <li>{s.address.line1}</li>}
                {s && <li>{`${s.address.suburb} ${s.address.state} ${s.address.postcode}`.trim()}</li>}
                {s?.phone && <li><a href={telHref(s.phone)}>{s.phone}</a></li>}
                {socials.map(([k, v]) => (
                  <li key={k}>
                    <a href={v} target="_blank" rel="noopener noreferrer">
                      {k[0]!.toUpperCase() + k.slice(1)}
                    </a>
                  </li>
                ))}
                {footerExtra}
              </ul>
            </div>
          </div>
          <div className="fine">
            <span>
              © {s?.name}
              {s?.locality ? `, ${s.locality}` : ''}
              {s?.address.state === 'TAS' ? ', Tasmania' : ''}
            </span>
            <span>
              {s?.hasPrivacy && <Link to="/privacy">Privacy</Link>}
              {s?.hasPrivacy && s?.hasTerms && ' · '}
              {s?.hasTerms && <Link to="/terms">Terms</Link>}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
