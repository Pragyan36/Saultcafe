import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MediaPicker, UploadButton } from '../components/admin/MediaPicker';
import { MoneyInput } from '../components/admin/MoneyInput';
import { Dialog, FormError, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api, ApiError, qs } from '../services/api';
import type { Paged } from '../types/admin';
import type { AdminCategory, AdminItem, AdminOptionGroup, AdminVariation } from '../types/menuAdmin';
import { money } from '../utils/money';

const DIETARY = ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'];
const catId = (i: AdminItem) => (typeof i.category === 'string' ? i.category : i.category._id);
const catName = (i: AdminItem) => (typeof i.category === 'string' ? '' : i.category.name);

export function MenuItemsPage() {
  return (
    <RequirePerm perm="menu.read">
      <ItemsInner />
    </RequirePerm>
  );
}

function ItemsInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<AdminItem | 'new' | null>(null);
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => api.get<AdminCategory[]>('/api/admin/menu/categories') });
  const items = useQuery({
    queryKey: ['admin', 'items', category, q],
    queryFn: () => api.get<Paged<AdminItem>>(`/api/admin/menu/items${qs({ category, q, limit: 200 })}`),
  });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'items'] });
    qc.invalidateQueries({ queryKey: ['public'] });
  };
  const avail = useMutation({
    mutationFn: (i: AdminItem) => api.patch(`/api/admin/menu/items/${i._id}`, { isAvailable: !i.isAvailable }),
    onSuccess: invalidate,
  });
  const setPhoto = useMutation({
    mutationFn: ({ i, image }: { i: AdminItem; image: string }) => api.patch(`/api/admin/menu/items/${i._id}`, { image }),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: (i: AdminItem) => api.del(`/api/admin/menu/items/${i._id}`), onSuccess: invalidate });
  const move = useMutation({
    mutationFn: async ({ i, dir }: { i: AdminItem; dir: -1 | 1 }) => {
      const list = (items.data?.items ?? []).filter((x) => catId(x) === catId(i));
      const at = list.findIndex((x) => x._id === i._id);
      const to = at + dir;
      if (to < 0 || to >= list.length) return;
      [list[at], list[to]] = [list[to]!, list[at]!];
      await api.patch('/api/admin/menu/items/reorder', { ids: list.map((x) => x._id) });
    },
    onSuccess: invalidate,
  });
  const writable = can('menu.write');
  const catRank = new Map((cats.data ?? []).map((c, k) => [c._id, k]));
  const rows = [...(items.data?.items ?? [])].sort((a, b) => (catRank.get(catId(a)) ?? 0) - (catRank.get(catId(b)) ?? 0) || a.sortOrder - b.sortOrder);

  return (
    <>
      <PageHead eyebrow="Dishes, prices & stock" title="Menu items">
        {writable && (
          <button className="btn btn-red" onClick={() => setEditing('new')} disabled={!cats.data?.length}>
            Add item
          </button>
        )}
      </PageHead>
      <div className="toolbar">
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {cats.data?.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
        <input type="search" placeholder="Search dishes" aria-label="Search dishes" value={q} onChange={(e) => setQ(e.target.value)} />
        {category && <span className="muted">Use ↑ ↓ to set the order shown on the menu.</span>}
      </div>
      <FormError error={avail.error ?? remove.error ?? move.error ?? setPhoto.error} />
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Photo</th>
              <th>Dish</th>
              <th>Category</th>
              <th>Price</th>
              <th>On the website</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i._id}>
                <td style={{ width: 96 }}>
                  <DishThumb item={i} />
                  {writable && can('media.write') && (
                    <div style={{ marginTop: 6 }}>
                      <UploadButton accept="image/jpeg,image/png,image/webp" label={photoOf(i) ? 'Change' : 'Add photo'} onUploaded={(a) => setPhoto.mutate({ i, image: a._id })} />
                    </div>
                  )}
                </td>
                <td>
                  <b>{i.name}</b>{' '}
                  {i.isFeatured && <span className="pill">Popular</span>} {i.isSpecial && <span className="pill">Special</span>}
                  {i.badges.map((b) => (
                    <span key={b} className="pill" style={{ marginLeft: 4 }}>
                      {b}
                    </span>
                  ))}
                  <div className="muted">{i.description}</div>
                </td>
                <td>{catName(i)}</td>
                <td>
                  {money(i.priceCents)}
                  {i.variations.length > 0 && <div className="muted">{i.variations.length} sizes</div>}
                </td>
                <td>
                  {writable ? (
                    <label className="check">
                      <input type="checkbox" checked={i.isAvailable} disabled={avail.isPending} onChange={() => avail.mutate(i)} />
                      <span className={`pill ${i.isAvailable ? 'ok' : 'off'}`}>{i.isAvailable ? 'Available' : 'Sold out'}</span>
                    </label>
                  ) : (
                    <span className={`pill ${i.isAvailable ? 'ok' : 'off'}`}>{i.isAvailable ? 'Available' : 'Sold out'}</span>
                  )}
                </td>
                <td>
                  {writable && (
                    <div className="actions">
                      {category && (
                        <>
                          <button className="btn btn-plain btn-sm" aria-label={`Move ${i.name} up`} onClick={() => move.mutate({ i, dir: -1 })}>
                            ↑
                          </button>
                          <button className="btn btn-plain btn-sm" aria-label={`Move ${i.name} down`} onClick={() => move.mutate({ i, dir: 1 })}>
                            ↓
                          </button>
                        </>
                      )}
                      <button className="btn btn-plain btn-sm" onClick={() => setEditing(i)}>
                        Edit
                      </button>
                      <button
                        className="btn btn-plain btn-sm"
                        onClick={() => confirm(`Remove ${i.name} from the menu? Past orders keep it.`) && remove.mutate(i)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {items.data?.items.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-state">
                  No dishes found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editing && cats.data && (
        <ItemDialog item={editing === 'new' ? null : editing} cats={cats.data} defaultCat={category} onClose={() => setEditing(null)} onSaved={invalidate} />
      )}
    </>
  );
}

function ItemDialog({
  item,
  cats,
  defaultCat,
  onClose,
  onSaved,
}: {
  item: AdminItem | null;
  cats: AdminCategory[];
  defaultCat: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const groups = useQuery({ queryKey: ['admin', 'option-groups'], queryFn: () => api.get<AdminOptionGroup[]>('/api/admin/menu/option-groups') });
  const [f, setF] = useState(() => ({
    name: item?.name ?? '',
    description: item?.description ?? '',
    category: item ? catId(item) : defaultCat || cats[0]!._id,
    priceCents: item?.priceCents ?? 0,
    badges: item?.badges.join(', ') ?? '',
    dietary: item?.dietary ?? [],
    isAvailable: item?.isAvailable ?? true,
    isFeatured: item?.isFeatured ?? false,
    featuredSort: item?.featuredSort ?? 0,
    isSpecial: item?.isSpecial ?? false,
    variations: (item?.variations ?? []).map(({ _id, name, priceCents, isDefault, isAvailable }) => ({ _id, name, priceCents, isDefault, isAvailable })) as AdminVariation[],
    optionGroups: item?.optionGroups.map(String) ?? [],
    image: (item?.image && typeof item.image === 'object' ? item.image._id : (item?.image as string | null | undefined)) ?? null,
  }));
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        badges: f.badges
          .split(',')
          .map((b) => b.trim())
          .filter(Boolean),
      };
      return item ? api.patch(`/api/admin/menu/items/${item._id}`, body) : api.post('/api/admin/menu/items', body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fields : undefined;

  return (
    <Dialog title={item ? `Edit ${item.name}` : 'Add a dish'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <FormError error={save.error} />
        <div className="field">
          <label htmlFor="it-name">Name</label>
          <input id="it-name" value={f.name} required maxLength={100} onChange={(e) => set('name', e.target.value)} />
          {fe?.name && <span className="err">{fe.name}</span>}
        </div>
        <div className="field">
          <label htmlFor="it-desc">Description</label>
          <textarea id="it-desc" rows={2} maxLength={600} value={f.description} onChange={(e) => set('description', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="it-cat">Category</label>
          <select id="it-cat" value={f.category} onChange={(e) => set('category', e.target.value)}>
            {cats.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <MediaPicker label="Photo" value={f.image} onChange={(id) => set('image', id)} />
        <MoneyInput label="Price" cents={f.priceCents} onChange={(c) => set('priceCents', c)} error={fe?.priceCents} />
        <div className="field">
          <label htmlFor="it-badges">Badges</label>
          <input id="it-badges" value={f.badges} placeholder="e.g. Top seller, Vegetarian" onChange={(e) => set('badges', e.target.value)} />
          <span className="hint">Comma separated. The first one shows on the menu card.</span>
        </div>
        <fieldset className="perm-group" style={{ border: 0, margin: 0, borderTop: '1px dashed var(--line)' }}>
          <h3>Dietary</h3>
          {DIETARY.map((d) => (
            <label key={d} className="check">
              <input
                type="checkbox"
                checked={f.dietary.includes(d)}
                onChange={() => set('dietary', f.dietary.includes(d) ? f.dietary.filter((x) => x !== d) : [...f.dietary, d])}
              />
              <span>{d}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="perm-group" style={{ border: 0, margin: 0, borderTop: '1px dashed var(--line)' }}>
          <h3>Where it shows</h3>
          <label className="check">
            <input type="checkbox" checked={f.isAvailable} onChange={(e) => set('isAvailable', e.target.checked)} />
            <span>Available to order (untick for sold out)</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={f.isFeatured} onChange={(e) => set('isFeatured', e.target.checked)} />
            <span>Show in "Popular" on the homepage and menu</span>
          </label>
          {f.isFeatured && (
            <label className="check" style={{ alignItems: 'center' }}>
              <span>Position in Popular</span>
              <input type="number" min={0} max={999} style={{ width: 80 }} value={f.featuredSort} onChange={(e) => set('featuredSort', +e.target.value)} />
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={f.isSpecial} onChange={(e) => set('isSpecial', e.target.checked)} />
            <span>Show in "The big plates" specials on the homepage</span>
          </label>
        </fieldset>

        <fieldset className="perm-group" style={{ border: 0, margin: 0, borderTop: '1px dashed var(--line)' }}>
          <h3>Sizes (optional)</h3>
          <p className="muted" style={{ marginBottom: 8, fontSize: '.85rem' }}>
            If you add sizes, each size's price replaces the price above.
          </p>
          {f.variations.map((v, k) => (
            <div key={k} className="toolbar" style={{ marginBottom: 8 }}>
              <input
                aria-label="Size name"
                value={v.name}
                placeholder="e.g. Large"
                onChange={(e) => set('variations', f.variations.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)))}
              />
              <MoneyInput compact label="Size price" cents={v.priceCents} onChange={(c) => set('variations', f.variations.map((x, j) => (j === k ? { ...x, priceCents: c } : x)))} />
              <label className="check">
                <input type="radio" name="defaultVar" checked={v.isDefault} onChange={() => set('variations', f.variations.map((x, j) => ({ ...x, isDefault: j === k })))} />
                Default
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={v.isAvailable}
                  onChange={(e) => set('variations', f.variations.map((x, j) => (j === k ? { ...x, isAvailable: e.target.checked } : x)))}
                />
                Available
              </label>
              <button type="button" className="btn btn-plain btn-sm" onClick={() => set('variations', f.variations.filter((_, j) => j !== k))}>
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-plain btn-sm"
            onClick={() => set('variations', [...f.variations, { name: '', priceCents: f.priceCents, isDefault: f.variations.length === 0, isAvailable: true }])}
          >
            Add size
          </button>
          {fe?.variations && <div className="err">{fe.variations}</div>}
        </fieldset>

        <fieldset className="perm-group" style={{ border: 0, margin: 0, borderTop: '1px dashed var(--line)' }}>
          <h3>Add-ons & choices</h3>
          {groups.data?.length === 0 && <p className="muted">Create option groups (e.g. Sauce, Milk) on the Options page first.</p>}
          {groups.data?.map((g) => (
            <label key={g._id} className="check">
              <input
                type="checkbox"
                checked={f.optionGroups.includes(g._id)}
                onChange={() => set('optionGroups', f.optionGroups.includes(g._id) ? f.optionGroups.filter((x) => x !== g._id) : [...f.optionGroups, g._id])}
              />
              <span>
                {g.name} {g.internalName && <span className="muted">({g.internalName})</span>} — {g.choices.map((c) => c.name).join(', ')}
              </span>
            </label>
          ))}
        </fieldset>

        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={save.isPending}>
            Save dish
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const photoOf = (i: AdminItem) => (i.image && typeof i.image === 'object' ? i.image : null);

/** Dish photo, or a tidy placeholder in the site's cream tone when none has been added yet. */
function DishThumb({ item }: { item: AdminItem }) {
  const img = photoOf(item);
  const box = { width: 80, height: 60, borderRadius: 8, display: 'block' } as const;
  return img ? (
    <img src={img.url} alt={img.alt || item.name} loading="lazy" style={{ ...box, objectFit: 'cover' }} />
  ) : (
    <span style={{ ...box, background: 'var(--cream)', border: '1.5px dashed rgba(208,0,32,.35)', color: 'var(--ink-2)', fontSize: '.68rem', fontWeight: 700, display: 'grid', placeItems: 'center', textAlign: 'center', lineHeight: 1.2 }}>
      No photo
    </span>
  );
}
