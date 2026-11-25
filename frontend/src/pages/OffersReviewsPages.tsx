import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LogoFallback } from '../components/site/MenuCard';
import { Icon } from '../components/site/Sprite';
import { api, ApiError } from '../services/api';
import { InfoLayout, PageHero } from './InfoPages';

interface Promo { id: string; title: string; body: string; image: { url: string; alt: string } | null; code: string | null; ctaLabel: string; ctaLink: string; endsAt?: string | null }
interface ReviewList { items: { _id: string; name: string; rating: number; body: string; verified: boolean; reply: string; createdAt: string }[]; total: number; page: number; limit: number; average: number | null }

export function OffersPage() {
  const q = useQuery({ queryKey: ['public', 'promotions'], queryFn: () => api.get<Promo[]>('/api/public/promotions') });
  return (
    <InfoLayout>
      <PageHero eyebrow="Good deals" title="Offers" />
      <section className="sec band popular">
        <div className="inner">
          {q.data?.length === 0 && (
            <div className="prose">
              <p>No offers running right now. Check back soon.</p>
              <p>
                <Link className="btn btn-red" to="/menu">
                  See the menu
                </Link>
              </p>
            </div>
          )}
          <div className="pops">
            {q.data?.map((p) => (
              <article className="pop" key={p.id}>
                {p.image ? (
                  <div className="ph">
                    <img src={p.image.url} alt={p.image.alt} loading="lazy" />
                  </div>
                ) : (
                  <LogoFallback />
                )}
                {p.code && <span className="badge">Code {p.code}</span>}
                <h3>{p.title}</h3>
                <p>{p.body}</p>
                <div className="foot">
                  <span className="pr" style={{ fontSize: '.95rem' }}>
                    {p.endsAt ? `Until ${new Date(p.endsAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}` : ''}
                  </span>
                  {p.ctaLink && (
                    <Link className="order" to={p.ctaLink} aria-label={p.ctaLabel || p.title}>
                      <Icon id="i-arrow" />
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </InfoLayout>
  );
}

const Stars = ({ n }: { n: number }) => (
  <span aria-label={`${n} out of 5 stars`}>
    <span style={{ color: 'var(--red)' }}>{'★'.repeat(n)}</span>
    <span style={{ color: 'var(--line)' }}>{'★'.repeat(5 - n)}</span>
  </span>
);

export function ReviewsPage() {
  const [params] = useSearchParams();
  const order = params.get('order') && params.get('t') ? { publicId: params.get('order')!, token: params.get('t')! } : undefined;
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ['public', 'reviews', page], queryFn: () => api.get<ReviewList>(`/api/public/reviews?page=${page}`) });
  const [f, setF] = useState({ name: '', rating: 5, body: '', website: '' });
  const send = useMutation({ mutationFn: () => api.post<{ message: string }>('/api/public/reviews', { ...f, ...(order ? { order } : {}) }) });
  const d = list.data;
  return (
    <InfoLayout>
      <PageHero eyebrow="What Moonah says" title="Reviews" intro={d?.average ? `Rated ${d.average} out of 5 from ${d.total} review${d.total === 1 ? '' : 's'}.` : undefined} />
      <section className="sec band">
        <div className="inner split">
          <div>
            {d?.total === 0 && <p style={{ color: 'var(--ink-2)' }}>No reviews yet. Be the first!</p>}
            <div className="specials" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
              {d?.items.map((r) => (
                <div key={r._id} className="special" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
                  <h3>
                    {r.name} <Stars n={r.rating} />
                    {r.verified && <small style={{ fontWeight: 600, color: 'var(--ink-2)', textTransform: 'none' }}> · ordered with us</small>}
                  </h3>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{r.body}</p>
                  {r.reply && (
                    <p style={{ borderLeft: '3px solid var(--red)', paddingLeft: 10 }}>
                      <b>Reply from the café:</b> {r.reply}
                    </p>
                  )}
                </div>
              ))}
            </div>
            {d && d.total > d.limit && (
              <div className="cta">
                <button className="btn btn-dark" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Newer
                </button>
                <button className="btn btn-dark" disabled={page * d.limit >= d.total} onClick={() => setPage(page + 1)}>
                  Older
                </button>
              </div>
            )}
          </div>
          <div>
            <h2 className="h2" style={{ marginBottom: 16 }}>Leave a review</h2>
            {send.isSuccess ? (
              <div className="ok-box" role="status">{send.data.message}</div>
            ) : (
              <form className="form" onSubmit={(e) => (e.preventDefault(), send.mutate())}>
                {order && <p className="ok-box">Thanks for ordering! Your review will be marked as from a real order.</p>}
                <div className="fld">
                  <label htmlFor="rv-name">Your name</label>
                  <input id="rv-name" required maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
                </div>
                <fieldset className="fld" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend style={{ fontWeight: 700, fontSize: '.9rem', marginBottom: 6 }}>Rating</legend>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={f.rating === n} onClick={() => setF({ ...f, rating: n })} style={{ font: 'inherit', fontSize: '1.8rem', background: 'none', border: 0, cursor: 'pointer', color: n <= f.rating ? 'var(--red)' : 'var(--line)' }}>
                        ★
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="fld">
                  <label htmlFor="rv-body">Your review</label>
                  <textarea id="rv-body" rows={5} required minLength={10} maxLength={1500} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
                </div>
                <div className="hp" aria-hidden="true">
                  <input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
                </div>
                {send.error && <div className="err-box" role="alert">{send.error instanceof ApiError ? send.error.message : 'Could not send. Please try again.'}</div>}
                <div>
                  <button className="btn btn-red" disabled={send.isPending}>
                    Send review
                  </button>
                </div>
                <p style={{ fontSize: '.85rem', color: 'var(--ink-2)' }}>Reviews appear after a quick check by our team.</p>
              </form>
            )}
          </div>
        </div>
      </section>
    </InfoLayout>
  );
}
