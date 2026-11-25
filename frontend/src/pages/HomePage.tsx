import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { startIntro, type IntroHandles } from '../components/site/logoIntro';
import { Icon } from '../components/site/Sprite';
import { look } from '../components/site/MenuCard';
import { mapsDirections, useContent, useHero, useHours, useMenu, useSettings } from '../hooks/usePublic';
import { DAY_NAMES, fmtPeriods, statusSub } from '../utils/hours';
import { addressLine, SiteLayout, telHref } from '../layouts/SiteLayout';
import type { HomeContent } from '../types/content';
import type { PublicItem } from '../types/public';
import { money } from '../utils/money';
import '../styles/home.css';

/** Port of original-ui/index.html. Every word, price and image now comes from the API. */
export function HomePage() {
  const { data: s } = useSettings();
  const { data: c } = useContent<HomeContent>('home');
  const { data: hero } = useHero();
  const menu = useMenu();
  const { data: hours } = useHours();
  const st = hours?.status;
  const root = useRef<HTMLDivElement>(null);
  const intro = useRef<IntroHandles | null>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const blur = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!root.current) return;
    intro.current = startIntro(root.current);
    return () => intro.current?.destroy();
  }, []);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  }, []);
  useEffect(() => {
    [vid.current, blur.current].forEach((v) => {
      if (!v) return;
      if (playing) v.play().catch(() => {});
      else v.pause();
    });
  }, [playing, hero?.url]);

  const all = menu.data?.categories.flatMap((cat) => cat.items.map((i) => ({ ...i, cat: cat.name }))) ?? [];
  const popular = all.filter((i) => i.isFeatured).sort((a, b) => a.featuredSort - b.featuredSort);
  const specials = all.filter((i) => i.isSpecial);
  const directions = s ? mapsDirections(s) : '#';

  return (
    <div ref={root}>
      <SiteLayout
        page="home"
        brand={<Link className="brand" to="/" aria-label={`${s?.shortName ?? ''} home`} id="brand" />}
        footMark={<div id="footMark" />}
        navExtra={
          <Link className="btn btn-red" to="/menu">
            Order online
          </Link>
        }
        footerExtra={
          <li>
            <button className="replay" type="button" onClick={() => intro.current?.replay()}>
              Replay intro
            </button>
          </li>
        }
      >
        <div className="intro" id="intro" aria-hidden="true">
          <div className="stage" id="stage" />
        </div>

        <main id="top">
          {/* HERO */}
          <div className="hero band" id="hero">
            {hero?.type === 'video' ? (
              <video className="hero-bgvid" ref={blur} src={hero.url} poster={hero.posterUrl ?? undefined} autoPlay muted loop playsInline preload="auto" aria-hidden="true" />
            ) : hero ? (
              <img className="hero-bgvid" src={hero.url} alt="" aria-hidden="true" />
            ) : null}
            <div className="inner">
              <div>
                <div className="script reveal">{c?.hero.script}</div>
                <h1 className="reveal">
                  {c?.hero.headline} <span>{c?.hero.headlineAccent}</span>
                </h1>
                <p className="lede reveal">{c?.hero.lede}</p>
                <div className="cta reveal">
                  <Link className="btn btn-red" to="/menu">
                    <Icon id="i-bag" />
                    Order online
                  </Link>
                  <Link className="btn btn-line" to="/menu">
                    View menu
                  </Link>
                </div>
                {st && (
                  <div className={`status reveal${st.open ? '' : ' closed'}`} id="status">
                    <span className="dot" />
                    <span>
                      <b id="statusText">{st.open ? 'Open now' : 'Closed now'}</b> <span id="statusSub">{statusSub(st)}</span>
                    </span>
                  </div>
                )}
              </div>
              <div className="hero-visual reveal" aria-hidden="true">
                <div className="ring" />
                <div className="vidwrap">
                  {hero?.type === 'video' ? (
                    <video ref={vid} src={hero.url} poster={hero.posterUrl ?? undefined} autoPlay muted loop playsInline preload="auto" />
                  ) : hero ? (
                    <img src={hero.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', maxWidth: 'none' }} />
                  ) : null}
                </div>
                {c?.priceTag.show && c.priceTag.priceCents !== undefined && (
                  <div className="price-tag">
                    <span>
                      <small>{c.priceTag.topLabel}</small>
                      <b>{money(c.priceTag.priceCents)}</b>
                      <small>{c.priceTag.bottomLabel}</small>
                    </span>
                  </div>
                )}
                {c?.award.show && (
                  <div className="award-tag">
                    <span className="yr">{c.award.year}</span>
                    <span>
                      <b>{c.award.title}</b>
                      <small>{c.award.subtitle}</small>
                    </span>
                  </div>
                )}
              </div>
            </div>
            {hero?.type === 'video' && (
              <button className="pause" type="button" aria-pressed={!playing} onClick={() => setPlaying((p) => !p)}>
                {playing ? 'Pause video' : 'Play video'}
              </button>
            )}
          </div>

          {/* FEATURES */}
          {!!c?.features.length && (
            <div className="features band">
              <div className="inner">
                {c.features.map((f) => (
                  <div className="feature" key={f.title}>
                    <span className="ic">
                      <Icon id={f.icon} />
                    </span>
                    <span>
                      <b>{f.title}</b>
                      <small>{f.text}</small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* POPULAR */}
          {popular.length > 0 && (
            <section className="sec band popular" id="popular" aria-labelledby="popTitle">
              <div className="inner">
                <div className="sec-head center">
                  <div className="script">{c?.popular.eyebrow}</div>
                  <h2 className="h2" id="popTitle">
                    {c?.popular.title}
                  </h2>
                  <p className="sub">{c?.popular.sub}</p>
                </div>
                <div className="pops" id="pops">
                  {popular.map((i) => (
                    <PopCard key={i.id} item={i} cat={i.cat} />
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* QUALITY */}
          {c && (
            <section className="sec band quality" aria-labelledby="qTitle">
              <div className="inner">
                <div className="q-visual">
                  {c.quality.image && <img src={c.quality.image.url} alt={c.quality.image.alt} width={900} height={900} loading="lazy" />}
                  {c.quality.stamp.show && (
                    <div className="stamp">
                      <span>
                        {c.quality.stamp.line1}
                        <br />
                        {c.quality.stamp.line2}
                        <small>{c.quality.stamp.small}</small>
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <div className="script">{c.quality.eyebrow}</div>
                  <h2 className="h2" id="qTitle">
                    {c.quality.title}
                  </h2>
                  <p className="body">{c.quality.body}</p>
                  <ul className="checks">
                    {c.quality.checks.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                  <div className="sign">
                    <a className="btn btn-dark" href="#visit">
                      Visit us
                      <Icon id="i-arrow" />
                    </a>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* SPECIALS */}
          {specials.length > 0 && (
            <section className="sec band specials-sec" id="specials" aria-labelledby="spTitle">
              <div className="inner">
                <div className="sec-head center">
                  <div className="script">{c?.specials.eyebrow}</div>
                  <h2 className="h2" id="spTitle">
                    {c?.specials.title}
                  </h2>
                  <p className="sub">{c?.specials.sub}</p>
                </div>
                <div className="specials" id="specialsList">
                  {specials.map((i) => (
                    <div className="special" key={i.id}>
                      <h3>{i.name}</h3>
                      <p>{i.description}</p>
                      <span className="pr">{i.isAvailable ? money(i.priceCents) : 'Sold out'}</span>
                    </div>
                  ))}
                </div>
                {c?.specials.note && <p className="sauce center">{c.specials.note}</p>}
                <div className="cta" style={{ justifyContent: 'center' }}>
                  <Link className="btn btn-red" to="/menu">
                    See the full menu &amp; order
                  </Link>
                </div>
              </div>
            </section>
          )}

          {/* ORDER BAND */}
          {c && (
            <div className="order-band band">
              <div className="inner">
                <div>
                  <h2>{c.orderBand.title}</h2>
                  <p>{c.orderBand.text}</p>
                </div>
                <Link className="btn btn-white" to="/menu">
                  <Icon id="i-bag" />
                  Order now
                </Link>
              </div>
            </div>
          )}

          {/* VISIT */}
          {s && (
            <section className="sec band visit" id="visit" aria-labelledby="visitTitle">
              <div className="inner">
                <div>
                  <div className="script">{c?.visit.eyebrow}</div>
                  <h2 className="h2" id="visitTitle">
                    {c?.visit.title}
                  </h2>
                  <div className="info">
                    <div className="info-row">
                      <span className="ic">
                        <Icon id="i-pin" />
                      </span>
                      <span>
                        <b>Address</b>
                        {addressLine(s)}
                      </span>
                    </div>
                    {s.phone && (
                      <div className="info-row">
                        <span className="ic">
                          <Icon id="i-phone" />
                        </span>
                        <span>
                          <b>Phone</b>
                          <a href={telHref(s.phone)} style={{ textDecoration: 'none' }}>
                            {s.phone}
                          </a>
                          <button
                            className="copy-btn"
                            type="button"
                            onClick={() =>
                              navigator.clipboard?.writeText(s.phone).then(() => {
                                setCopied(true);
                                setTimeout(() => setCopied(false), 1600);
                              })
                            }
                          >
                            {copied ? 'Copied' : 'Copy'}
                          </button>
                        </span>
                      </div>
                    )}
                    <div className="info-row">
                      <span className="ic">
                        <Icon id="i-bag" />
                      </span>
                      <span>
                        <b>Pickup</b>
                        <Link to="/menu">Order online</Link>, collect in store
                      </span>
                    </div>
                  </div>
                  <div className="cta">
                    <a className="btn btn-red" href={directions} target="_blank" rel="noopener noreferrer">
                      Get directions
                      <Icon id="i-arrow" />
                    </a>
                  </div>
                </div>
                {hours && st && (
                  <div className="hours">
                    <h3>
                      Opening hours{' '}
                      <span className={`status${st.open ? '' : ' closed'}`} id="status2">
                        <span className="dot" />
                        <b id="status2Text">{st.open ? 'Open now' : 'Closed now'}</b>
                      </span>
                    </h3>
                    <table aria-label="Opening hours">
                      <tbody id="hoursBody">
                        {[2, 3, 4, 5, 6, 0, 1].map((d) => {
                          const w = hours.weekly.find((x) => x.day === d)!;
                          const today = d === st.now.day;
                          const shut = w.closed || !w.periods.length;
                          return (
                            <tr key={d} className={`${today ? 'today' : ''} ${shut ? 'shut' : ''}`}>
                              <td>
                                {DAY_NAMES[d]}
                                {today ? ' · Today' : ''}
                              </td>
                              <td>{shut ? 'Closed' : fmtPeriods(w.periods)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {hours.specials.slice(0, 4).map((x) => (
                      <p className="note" key={x.date}>
                        {new Date(x.date + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}
                        {x.label ? ` (${x.label})` : ''}: {x.closed ? 'Closed' : fmtPeriods(x.periods)}
                      </p>
                    ))}
                    {c?.visit.hoursNote && <p className="note">{c.visit.hoursNote}</p>}
                  </div>
                )}
              </div>
            </section>
          )}
        </main>
      </SiteLayout>
    </div>
  );
}

function PopCard({ item, cat }: { item: PublicItem; cat: string }) {
  const [t, ic] = look(item.name, cat);
  const POP_LOOK: Record<string, string> = { 't-egg': 't-egg', 't-pasta': 't-pasta', 't-fish': 't-fish' };
  return (
    <article className="pop">
      {item.image ? (
        <div className="ph">
          <img src={item.image.url} alt={item.image.alt} loading="lazy" />
        </div>
      ) : (
        <div className={`ph dummy ${POP_LOOK[t] ?? ''}`} aria-hidden="true">
          <Icon id={ic} />
          <span className="note">Photo coming soon</span>
        </div>
      )}
      {item.badges[0] && <span className="badge">{item.badges[0]}</span>}
      <h3>{item.name}</h3>
      <p>{item.description}</p>
      <div className="foot">
        <span className="pr">{money(item.priceCents)}</span>
        <Link className="order" to={`/menu/${item.slug}`} aria-label={`Order ${item.name} for pickup`}>
          <Icon id="i-bag" />
        </Link>
      </div>
    </article>
  );
}
