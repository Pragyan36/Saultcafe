import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { MediaPicker, Thumb, UploadButton, type Asset } from '../components/admin/MediaPicker';
import { FormError, PageHead, fmtDateTime } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api } from '../services/api';
import type { Paged } from '../types/admin';
import type { AdminItem } from '../types/menuAdmin';

/* ---------- small form helpers ---------- */
function Txt({ label, value, onChange, max, area, hint }: { label: string; value: string; onChange: (v: string) => void; max: number; area?: boolean; hint?: string }) {
  const id = label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {area ? (
        <textarea id={id} rows={4} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input id={id} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card" style={{ marginBottom: 18 }}>
      <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 14 }}>{title}</h2>
      {children}
    </section>
  );
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check" style={{ marginBottom: 10 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** Loads a content key into local state and saves the whole object back. */
function useContentForm<T>(key: string) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'content', key], queryFn: () => api.get<{ data: T | null; updatedAt: string | null }>(`/api/admin/content/${key}`) });
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (q.data) setData(q.data.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: (d: T) => api.put(`/api/admin/content/${key}`, d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'content', key] });
      qc.invalidateQueries({ queryKey: ['public'] });
    },
  });
  return { data, setData, save, updatedAt: q.data?.updatedAt, loading: q.isLoading };
}

function SaveBar({ save, onSave }: { save: { isPending: boolean; isSuccess: boolean; error: unknown }; onSave: () => void }) {
  return (
    <div className="row-btns" style={{ position: 'sticky', bottom: 0, background: 'var(--soft)', padding: '12px 0' }}>
      {save.isSuccess && <span className="pill ok">Saved — live on the website</span>}
      <button className="btn btn-red" disabled={save.isPending} onClick={onSave}>
        {save.isPending ? 'Saving…' : 'Save changes'}
      </button>
    </div>
  );
}

/* ================= Homepage content ================= */
type Home = {
  hero: { script: string; headline: string; headlineAccent: string; lede: string };
  priceTag: { show: boolean; itemId: string | null; topLabel: string; bottomLabel: string };
  award: { show: boolean; year: string; title: string; subtitle: string };
  features: { icon: string; title: string; text: string }[];
  popular: { eyebrow: string; title: string; sub: string };
  quality: { eyebrow: string; title: string; body: string; checks: string[]; image: string | null; stamp: { show: boolean; line1: string; line2: string; small: string } };
  specials: { eyebrow: string; title: string; sub: string; note: string };
  orderBand: { title: string; text: string };
  visit: { eyebrow: string; title: string; hoursNote: string };
};
const ICONS: [string, string][] = [
  ['i-chef', 'Chef hat'], ['i-bag', 'Bag'], ['i-cup', 'Coffee cup'], ['i-seat', 'Table'], ['i-leaf', 'Leaf'],
  ['i-clock', 'Clock'], ['i-pin', 'Map pin'], ['i-phone', 'Phone'], ['i-bike', 'Bike'], ['i-check', 'Tick'],
];

export function HomeContentPage() {
  return (
    <RequirePerm perm="content.read">
      <HomeInner />
    </RequirePerm>
  );
}
function HomeInner() {
  const { data: d, setData, save, updatedAt, loading } = useContentForm<Home>('home');
  const items = useQuery({ queryKey: ['admin', 'items', 'all'], queryFn: () => api.get<Paged<AdminItem>>('/api/admin/menu/items?limit=200') });
  if (loading || !d) return <PageHead eyebrow="Website" title="Homepage" />;
  const up = <K extends keyof Home>(k: K, v: Partial<Home[K]>) => setData({ ...d, [k]: { ...(d[k] as object), ...v } } as Home);

  return (
    <>
      <PageHead eyebrow={updatedAt ? `Last saved ${fmtDateTime(updatedAt)}` : 'Website'} title="Homepage" />
      <p className="muted" style={{ marginBottom: 18 }}>
        Popular dishes and specials come from the menu (tick "Popular" or "Special" on a dish). Opening hours have their own page.
      </p>
      <FormError error={save.error} />
      <Section title="Hero">
        <Txt label="Small script line" max={60} value={d.hero.script} onChange={(v) => up('hero', { script: v })} />
        <Txt label="Headline" max={80} value={d.hero.headline} onChange={(v) => up('hero', { headline: v })} />
        <Txt label="Headline in red" max={80} value={d.hero.headlineAccent} onChange={(v) => up('hero', { headlineAccent: v })} />
        <Txt label="Intro text" max={300} area value={d.hero.lede} onChange={(v) => up('hero', { lede: v })} />
        <p className="muted">The hero video itself is managed on the Hero video page.</p>
      </Section>
      <Section title="Red price badge on the hero">
        <Check label="Show the badge" checked={d.priceTag.show} onChange={(v) => up('priceTag', { show: v })} />
        <div className="field">
          <label htmlFor="pt-item">Dish (its live menu price is shown)</label>
          <select id="pt-item" value={d.priceTag.itemId ?? ''} onChange={(e) => up('priceTag', { itemId: e.target.value || null })}>
            <option value="">None</option>
            {items.data?.items.map((i) => (
              <option key={i._id} value={i._id}>
                {i.name}
              </option>
            ))}
          </select>
        </div>
        <Txt label="Text above price" max={20} value={d.priceTag.topLabel} onChange={(v) => up('priceTag', { topLabel: v })} />
        <Txt label="Text below price" max={20} value={d.priceTag.bottomLabel} onChange={(v) => up('priceTag', { bottomLabel: v })} />
      </Section>
      <Section title="White badge on the hero">
        <Check label="Show the badge" checked={d.award.show} onChange={(v) => up('award', { show: v })} />
        <Txt label="Text in the dark circle (short, e.g. an emoji)" max={6} value={d.award.year} onChange={(v) => up('award', { year: v })} />
        <Txt label="Title" max={40} value={d.award.title} onChange={(v) => up('award', { title: v })} />
        <Txt label="Subtitle" max={40} value={d.award.subtitle} onChange={(v) => up('award', { subtitle: v })} />
      </Section>
      <Section title="Feature strip (up to 4)">
        {d.features.map((f, k) => (
          <div key={k} className="toolbar">
            <select aria-label="Icon" value={f.icon} onChange={(e) => setData({ ...d, features: d.features.map((x, j) => (j === k ? { ...x, icon: e.target.value } : x)) })}>
              {ICONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <input aria-label="Title" maxLength={40} value={f.title} onChange={(e) => setData({ ...d, features: d.features.map((x, j) => (j === k ? { ...x, title: e.target.value } : x)) })} />
            <input aria-label="Text" maxLength={80} value={f.text} onChange={(e) => setData({ ...d, features: d.features.map((x, j) => (j === k ? { ...x, text: e.target.value } : x)) })} />
            <button type="button" className="btn btn-plain btn-sm" onClick={() => setData({ ...d, features: d.features.filter((_, j) => j !== k) })}>
              Remove
            </button>
          </div>
        ))}
        {d.features.length < 4 && (
          <button type="button" className="btn btn-plain btn-sm" onClick={() => setData({ ...d, features: [...d.features, { icon: 'i-chef', title: 'New', text: '' }] })}>
            Add feature
          </button>
        )}
      </Section>
      <Section title="Popular section headings">
        <Txt label="Script line" max={60} value={d.popular.eyebrow} onChange={(v) => up('popular', { eyebrow: v })} />
        <Txt label="Title" max={80} value={d.popular.title} onChange={(v) => up('popular', { title: v })} />
        <Txt label="Subtitle" max={200} value={d.popular.sub} onChange={(v) => up('popular', { sub: v })} />
      </Section>
      <Section title='"Why Moonah loves us" section'>
        <MediaPicker label="Round photo" value={d.quality.image} onChange={(id) => up('quality', { image: id })} />
        <Txt label="Script line" max={60} value={d.quality.eyebrow} onChange={(v) => up('quality', { eyebrow: v })} />
        <Txt label="Title" max={100} value={d.quality.title} onChange={(v) => up('quality', { title: v })} />
        <Txt label="Text" max={1000} area value={d.quality.body} onChange={(v) => up('quality', { body: v })} />
        <Txt
          label="Tick list (one per line)"
          max={600}
          area
          value={d.quality.checks.join('\n')}
          onChange={(v) => up('quality', { checks: v.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8) })}
        />
        <Check label="Show the red stamp" checked={d.quality.stamp.show} onChange={(v) => up('quality', { stamp: { ...d.quality.stamp, show: v } })} />
        <div className="toolbar">
          <input aria-label="Stamp line 1" maxLength={20} value={d.quality.stamp.line1} onChange={(e) => up('quality', { stamp: { ...d.quality.stamp, line1: e.target.value } })} />
          <input aria-label="Stamp line 2" maxLength={20} value={d.quality.stamp.line2} onChange={(e) => up('quality', { stamp: { ...d.quality.stamp, line2: e.target.value } })} />
          <input aria-label="Stamp small text" maxLength={20} value={d.quality.stamp.small} onChange={(e) => up('quality', { stamp: { ...d.quality.stamp, small: e.target.value } })} />
        </div>
      </Section>
      <Section title="Specials section">
        <Txt label="Script line" max={60} value={d.specials.eyebrow} onChange={(v) => up('specials', { eyebrow: v })} />
        <Txt label="Title" max={80} value={d.specials.title} onChange={(v) => up('specials', { title: v })} />
        <Txt label="Subtitle" max={200} value={d.specials.sub} onChange={(v) => up('specials', { sub: v })} />
        <Txt label="Note under the list" max={200} value={d.specials.note} onChange={(v) => up('specials', { note: v })} />
      </Section>
      <Section title="Red order banner">
        <Txt label="Title" max={80} value={d.orderBand.title} onChange={(v) => up('orderBand', { title: v })} />
        <Txt label="Text" max={200} value={d.orderBand.text} onChange={(v) => up('orderBand', { text: v })} />
      </Section>
      <Section title="Visit section">
        <Txt label="Script line" max={60} value={d.visit.eyebrow} onChange={(v) => up('visit', { eyebrow: v })} />
        <Txt label="Title" max={80} value={d.visit.title} onChange={(v) => up('visit', { title: v })} />
        <Txt label="Note under opening hours" max={200} value={d.visit.hoursNote} onChange={(v) => up('visit', { hoursNote: v })} />
      </Section>
      <SaveBar save={save} onSave={() => save.mutate(d)} />
    </>
  );
}

/* ================= Other pages: About, Contact, Privacy, Terms ================= */
type About = { eyebrow: string; title: string; paragraphs: string[]; image: string | null };
type Contact = { eyebrow: string; title: string; intro: string };
type Legal = { title: string; body: string };

export function PagesContentPage() {
  return (
    <RequirePerm perm="content.read">
      <PageHead eyebrow="Website" title="Pages" />
      <AboutForm />
      <ContactForm />
      <LegalForm k="privacy" defaultTitle="Privacy policy" />
      <LegalForm k="terms" defaultTitle="Terms and conditions" />
    </RequirePerm>
  );
}
function AboutForm() {
  const { data: d, setData, save } = useContentForm<About>('about');
  if (!d) return null;
  return (
    <Section title="About page">
      <FormError error={save.error} />
      <Txt label="Script line" max={60} value={d.eyebrow} onChange={(v) => setData({ ...d, eyebrow: v })} />
      <Txt label="Title" max={100} value={d.title} onChange={(v) => setData({ ...d, title: v })} />
      <Txt
        label="Story (blank line between paragraphs)"
        max={20000}
        area
        value={d.paragraphs.join('\n\n')}
        onChange={(v) => setData({ ...d, paragraphs: v.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).slice(0, 12) })}
      />
      <MediaPicker label="Photo" value={d.image} onChange={(id) => setData({ ...d, image: id })} />
      <SaveBar save={save} onSave={() => save.mutate(d)} />
    </Section>
  );
}
function ContactForm() {
  const { data: d, setData, save } = useContentForm<Contact>('contact');
  if (!d) return null;
  return (
    <Section title="Contact page">
      <FormError error={save.error} />
      <Txt label="Script line" max={60} value={d.eyebrow} onChange={(v) => setData({ ...d, eyebrow: v })} />
      <Txt label="Title" max={100} value={d.title} onChange={(v) => setData({ ...d, title: v })} />
      <Txt label="Intro text" max={600} area value={d.intro} onChange={(v) => setData({ ...d, intro: v })} />
      <p className="muted">Address, phone, email, map and social links come from Restaurant settings.</p>
      <SaveBar save={save} onSave={() => save.mutate(d)} />
    </Section>
  );
}
function LegalForm({ k, defaultTitle }: { k: 'privacy' | 'terms'; defaultTitle: string }) {
  const f = useContentForm<Legal>(k);
  const d = f.data ?? { title: defaultTitle, body: '' };
  return (
    <Section title={defaultTitle}>
      <FormError error={f.save.error} />
      <p className="muted" style={{ marginBottom: 10 }}>
        Paste your own wording. Leave a blank line between paragraphs; start a line with "## " for a heading. The page and footer link appear once
        there is text. Have it checked for your business before publishing.
      </p>
      <Txt label="Title" max={100} value={d.title} onChange={(v) => f.setData({ ...d, title: v })} />
      <div className="field">
        <label htmlFor={`${k}-body`}>Text</label>
        <textarea id={`${k}-body`} rows={10} maxLength={30000} value={d.body} onChange={(e) => f.setData({ ...d, body: e.target.value })} />
      </div>
      <SaveBar save={f.save} onSave={() => f.save.mutate(d)} />
    </Section>
  );
}

/* ================= Hero video ================= */
interface Hero {
  id: string;
  label: string;
  type: 'video' | 'image';
  url: string;
  posterUrl: string | null;
  isActive: boolean;
  isOriginal: boolean;
  createdAt: string;
}
export function HeroPage() {
  return (
    <RequirePerm perm="content.read">
      <HeroInner />
    </RequirePerm>
  );
}
function HeroInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'hero'], queryFn: () => api.get<Hero[]>('/api/admin/hero') });
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'hero'] });
    qc.invalidateQueries({ queryKey: ['public', 'hero'] });
  };
  const add = useMutation({ mutationFn: (a: Asset) => api.post('/api/admin/hero', { asset: a._id, label: a.originalName ?? '' }), onSuccess: inv });
  const activate = useMutation({ mutationFn: (h: Hero) => api.post(`/api/admin/hero/${h.id}/activate`), onSuccess: inv });
  const remove = useMutation({ mutationFn: (h: Hero) => api.del(`/api/admin/hero/${h.id}`), onSuccess: inv });
  const w = can('content.write') && can('media.write');
  return (
    <>
      <PageHead eyebrow="Homepage" title="Hero video">
        {w && <UploadButton accept="video/mp4,video/webm,image/jpeg,image/png,image/webp" label="Upload new video or image" onUploaded={(a) => add.mutate(a)} />}
      </PageHead>
      <p className="muted" style={{ marginBottom: 16 }}>
        The original SAULT video is always kept. Upload an alternative and make it live, or switch back at any time. MP4 up to 60 MB; short loops look best.
      </p>
      <FormError error={add.error ?? activate.error ?? remove.error} />
      <div className="grid-stats" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))' }}>
        {list.data?.map((h) => (
          <div key={h.id} className="card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ aspectRatio: '1', borderRadius: '50%', overflow: 'hidden', background: 'var(--dark)' }}>
              {h.type === 'video' ? (
                <video src={h.url} poster={h.posterUrl ?? undefined} muted loop autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <img src={h.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              )}
            </div>
            <b>{h.label || (h.type === 'video' ? 'Video' : 'Image')}</b>
            <div>
              {h.isActive && <span className="pill ok">Live</span>} {h.isOriginal && <span className="pill">Original</span>}
            </div>
            {w && (
              <div className="row-btns" style={{ justifyContent: 'flex-start' }}>
                {!h.isActive && (
                  <button className="btn btn-red btn-sm" onClick={() => activate.mutate(h)}>
                    Make live
                  </button>
                )}
                {!h.isOriginal && !h.isActive && (
                  <button className="btn btn-plain btn-sm" onClick={() => confirm('Remove this hero option?') && remove.mutate(h)}>
                    Remove
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

/* ================= Gallery ================= */
interface GItem {
  _id: string;
  asset: { _id: string; url: string; kind: 'image' | 'video'; alt: string } | null;
  caption: string;
  alt: string;
  isPublished: boolean;
}
export function GalleryAdminPage() {
  return (
    <RequirePerm perm="content.read">
      <GalleryInner />
    </RequirePerm>
  );
}
function GalleryInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admin', 'gallery'], queryFn: () => api.get<GItem[]>('/api/admin/gallery') });
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'gallery'] });
    qc.invalidateQueries({ queryKey: ['public', 'gallery'] });
  };
  const add = useMutation({ mutationFn: (a: Asset) => api.post('/api/admin/gallery', { asset: a._id }), onSuccess: inv });
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: object }) => api.patch(`/api/admin/gallery/${id}`, body), onSuccess: inv });
  const remove = useMutation({ mutationFn: (id: string) => api.del(`/api/admin/gallery/${id}`), onSuccess: inv });
  const reorder = useMutation({ mutationFn: (ids: string[]) => api.patch('/api/admin/gallery/reorder', { ids }), onSuccess: inv });
  const items = list.data ?? [];
  const w = can('content.write');
  const move = (k: number, d: number) => {
    const ids = items.map((i) => i._id);
    const to = k + d;
    if (to < 0 || to >= ids.length) return;
    [ids[k], ids[to]] = [ids[to]!, ids[k]!];
    reorder.mutate(ids);
  };
  return (
    <>
      <PageHead eyebrow="Website" title="Gallery">
        {w && can('media.write') && <UploadButton accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" label="Upload photo" onUploaded={(a) => add.mutate(a)} />}
      </PageHead>
      <FormError error={add.error ?? patch.error ?? remove.error} />
      {items.length === 0 && <div className="card empty-state">No photos yet. Upload your first one.</div>}
      <div className="table-wrap" hidden={!items.length}>
        <table className="t">
          <tbody>
            {items.map((g, k) => (
              <tr key={g._id}>
                <td>
                  <Thumb a={g.asset} size={80} />
                </td>
                <td style={{ minWidth: 220 }}>
                  <input
                    aria-label="Caption"
                    placeholder="Caption (optional)"
                    defaultValue={g.caption}
                    maxLength={200}
                    disabled={!w}
                    onBlur={(e) => e.target.value !== g.caption && patch.mutate({ id: g._id, body: { caption: e.target.value } })}
                    style={{ width: '100%' }}
                  />
                  <input
                    aria-label="Description for screen readers"
                    placeholder="Describe the photo for screen readers"
                    defaultValue={g.alt}
                    maxLength={300}
                    disabled={!w}
                    onBlur={(e) => e.target.value !== g.alt && patch.mutate({ id: g._id, body: { alt: e.target.value } })}
                    style={{ width: '100%', marginTop: 6 }}
                  />
                </td>
                <td>
                  <label className="check">
                    <input type="checkbox" checked={g.isPublished} disabled={!w} onChange={() => patch.mutate({ id: g._id, body: { isPublished: !g.isPublished } })} />
                    Shown
                  </label>
                </td>
                <td>
                  {w && (
                    <div className="actions">
                      <button className="btn btn-plain btn-sm" aria-label="Move up" onClick={() => move(k, -1)}>
                        ↑
                      </button>
                      <button className="btn btn-plain btn-sm" aria-label="Move down" onClick={() => move(k, 1)}>
                        ↓
                      </button>
                      <button className="btn btn-plain btn-sm" onClick={() => confirm('Remove this photo from the gallery?') && remove.mutate(g._id)}>
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ================= Messages from the contact form ================= */
interface Msg {
  _id: string;
  name: string;
  email: string;
  phone: string;
  message: string;
  status: 'new' | 'read' | 'archived';
  createdAt: string;
}
export function MessagesPage() {
  return (
    <RequirePerm perm="customers.read">
      <MessagesInner />
    </RequirePerm>
  );
}
function MessagesInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const list = useQuery({ queryKey: ['admin', 'messages', status], queryFn: () => api.get<Paged<Msg>>(`/api/admin/messages?limit=50${status ? `&status=${status}` : ''}`) });
  const set = useMutation({
    mutationFn: ({ id, s }: { id: string; s: Msg['status'] }) => api.patch(`/api/admin/messages/${id}`, { status: s }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'messages'] }),
  });
  return (
    <>
      <PageHead eyebrow="From the contact form" title="Messages" />
      <div className="toolbar">
        <select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Inbox</option>
          <option value="new">New only</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      <div className="table-wrap">
        <table className="t">
          <tbody>
            {list.data?.items.map((m) => (
              <tr key={m._id}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <b>{m.name}</b> {m.status === 'new' && <span className="pill red">New</span>}
                  <div className="muted">
                    <a href={`mailto:${m.email}`}>{m.email}</a>
                    {m.phone && ` · ${m.phone}`}
                  </div>
                  <div className="muted">{fmtDateTime(m.createdAt)}</div>
                </td>
                <td style={{ whiteSpace: 'pre-wrap' }}>{m.message}</td>
                <td>
                  {can('customers.write') && (
                    <div className="actions">
                      {m.status === 'new' && (
                        <button className="btn btn-plain btn-sm" onClick={() => set.mutate({ id: m._id, s: 'read' })}>
                          Mark read
                        </button>
                      )}
                      {m.status !== 'archived' && (
                        <button className="btn btn-plain btn-sm" onClick={() => set.mutate({ id: m._id, s: 'archived' })}>
                          Archive
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {list.data?.items.length === 0 && (
              <tr>
                <td className="empty-state">No messages.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
