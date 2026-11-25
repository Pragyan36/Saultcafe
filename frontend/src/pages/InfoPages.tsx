import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { z } from 'zod';
import { Icon } from '../components/site/Sprite';
import { mapsDirections, mapsEmbed, useContent, useGallery, useSettings } from '../hooks/usePublic';
import { addressLine, SiteLayout, telHref } from '../layouts/SiteLayout';
import { api, ApiError } from '../services/api';
import type { AboutContent, ContactContent, LegalContent } from '../types/content';
import '../styles/home.css';
import '../styles/site-extra.css';

export function PageHero({ eyebrow, title, intro }: { eyebrow?: string; title: string; intro?: string }) {
  return (
    <div className="page-hero band">
      <div className="inner">
        {eyebrow && <div className="script">{eyebrow}</div>}
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
      </div>
    </div>
  );
}

export function InfoLayout({ children }: { children: ReactNode }) {
  return <SiteLayout page="home">{children}</SiteLayout>;
}

/* ---------- About ---------- */
export function AboutPage() {
  const { data: a, isError } = useContent<AboutContent>('about');
  return (
    <InfoLayout>
      <PageHero eyebrow={a?.eyebrow} title={a?.title ?? (isError ? 'About us' : '')} />
      <section className="sec band">
        <div className="inner split">
          <div className="prose">
            {a?.paragraphs.map((p, k) => <p key={k}>{p}</p>)}
            <div className="cta">
              <Link className="btn btn-red" to="/menu">
                <Icon id="i-bag" />
                See the menu
              </Link>
              <Link className="btn btn-dark" to="/contact">
                Visit us
              </Link>
            </div>
          </div>
          {a?.image && (
            <div className="q-visual" style={{ position: 'relative' }}>
              <img src={a.image.url} alt={a.image.alt} loading="lazy" />
            </div>
          )}
        </div>
      </section>
    </InfoLayout>
  );
}

/* ---------- Gallery ---------- */
export function GalleryPage() {
  const g = useGallery();
  return (
    <InfoLayout>
      <PageHero eyebrow="Take a look" title="Gallery" />
      <section className="sec band">
        <div className="inner">
          {g.data?.length === 0 && <p className="center" style={{ color: 'var(--ink-2)' }}>Photos are on their way.</p>}
          <div className="gallery">
            {g.data?.map((p) => (
              <figure key={p.id}>
                {p.kind === 'video' ? (
                  <video src={p.url} controls muted playsInline preload="metadata" aria-label={p.alt} />
                ) : (
                  <img src={p.url} alt={p.alt} width={p.width} height={p.height} loading="lazy" />
                )}
                {p.caption && <figcaption>{p.caption}</figcaption>}
              </figure>
            ))}
          </div>
        </div>
      </section>
    </InfoLayout>
  );
}

/* ---------- Contact ---------- */
const contactSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(100),
  email: z.string().trim().email('Enter a valid email.'),
  phone: z.string().trim().max(30),
  message: z.string().trim().min(5, 'Add a short message.').max(3000),
  website: z.string().max(0),
});

export function ContactPage() {
  const { data: s } = useSettings();
  const { data: c } = useContent<ContactContent>('contact');
  const f = useForm({ resolver: zodResolver(contactSchema), defaultValues: { name: '', email: '', phone: '', message: '', website: '' } });
  const send = useMutation({ mutationFn: (v: z.infer<typeof contactSchema>) => api.post('/api/public/contact', v) });
  const socials = s ? Object.entries(s.socials).filter(([, v]) => v) : [];
  const e = f.formState.errors;

  return (
    <InfoLayout>
      <PageHero eyebrow={c?.eyebrow} title={c?.title ?? 'Contact us'} intro={c?.intro || undefined} />
      <section className="sec band">
        <div className="inner split">
          <div>
            <h2 className="h2" style={{ marginBottom: 20 }}>Send us a message</h2>
            {send.isSuccess ? (
              <div className="ok-box" role="status">Thanks, your message has been sent. We'll get back to you soon.</div>
            ) : (
              <form className="form" noValidate onSubmit={f.handleSubmit((v) => send.mutate(v))}>
                {send.error && <div className="err-box" role="alert">{send.error instanceof ApiError ? send.error.message : 'Message not sent. Please try again.'}</div>}
                <div className="row">
                  <div className="fld">
                    <label htmlFor="c-name">Name</label>
                    <input id="c-name" autoComplete="name" {...f.register('name')} />
                    {e.name && <span className="err">{e.name.message}</span>}
                  </div>
                  <div className="fld">
                    <label htmlFor="c-phone">Phone (optional)</label>
                    <input id="c-phone" type="tel" autoComplete="tel" {...f.register('phone')} />
                  </div>
                </div>
                <div className="fld">
                  <label htmlFor="c-email">Email</label>
                  <input id="c-email" type="email" autoComplete="email" {...f.register('email')} />
                  {e.email && <span className="err">{e.email.message}</span>}
                </div>
                <div className="fld">
                  <label htmlFor="c-msg">Message</label>
                  <textarea id="c-msg" rows={5} {...f.register('message')} />
                  {e.message && <span className="err">{e.message.message}</span>}
                </div>
                <div className="hp" aria-hidden="true">
                  <label htmlFor="c-web">Leave this empty</label>
                  <input id="c-web" tabIndex={-1} autoComplete="off" {...f.register('website')} />
                </div>
                <div>
                  <button className="btn btn-red" disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send message'}</button>
                </div>
              </form>
            )}
          </div>
          {s && (
            <div>
              <div className="info" style={{ marginTop: 0 }}>
                <div className="info-row">
                  <span className="ic"><Icon id="i-pin" /></span>
                  <span><b>Address</b>{addressLine(s)}</span>
                </div>
                {s.phone && (
                  <div className="info-row">
                    <span className="ic"><Icon id="i-phone" /></span>
                    <span><b>Phone</b><a href={telHref(s.phone)}>{s.phone}</a></span>
                  </div>
                )}
                {s.email && (
                  <div className="info-row">
                    <span className="ic"><Icon id="i-check" /></span>
                    <span><b>Email</b><a href={`mailto:${s.email}`}>{s.email}</a></span>
                  </div>
                )}
              </div>
              {socials.length > 0 && (
                <div className="socials">
                  {socials.map(([k, v]) => (
                    <a key={k} className="btn btn-dark" href={v} target="_blank" rel="noopener noreferrer">
                      {k[0]!.toUpperCase() + k.slice(1)}
                    </a>
                  ))}
                </div>
              )}
              <div className="map" style={{ marginTop: 24 }}>
                <iframe title={`Map of ${addressLine(s)}`} src={mapsEmbed(s)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
              </div>
              <div className="cta">
                <a className="btn btn-red" href={mapsDirections(s)} target="_blank" rel="noopener noreferrer">
                  Get directions
                  <Icon id="i-arrow" />
                </a>
              </div>
            </div>
          )}
        </div>
      </section>
    </InfoLayout>
  );
}

/* ---------- Privacy / Terms: plain text from admin, "## " lines become headings ---------- */
export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const q = useContent<LegalContent>(kind);
  const blocks = (q.data?.body ?? '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const fallback = kind === 'privacy' ? 'Privacy policy' : 'Terms and conditions';
  return (
    <InfoLayout>
      <PageHero title={q.data?.title ?? fallback} />
      <section className="sec band">
        <div className="inner prose">
          {q.isError && <p>This page hasn't been published yet.</p>}
          {blocks.map((b, k) => (b.startsWith('## ') ? <h2 key={k}>{b.slice(3)}</h2> : <p key={k} style={{ whiteSpace: 'pre-line' }}>{b}</p>))}
        </div>
      </section>
    </InfoLayout>
  );
}
