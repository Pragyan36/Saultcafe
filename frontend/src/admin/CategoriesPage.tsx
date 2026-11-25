import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog, FormError, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api } from '../services/api';
import type { AdminCategory } from '../types/menuAdmin';

export function CategoriesPage() {
  return (
    <RequirePerm perm="menu.read">
      <CatsInner />
    </RequirePerm>
  );
}

function CatsInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AdminCategory | 'new' | null>(null);
  const cats = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => api.get<AdminCategory[]>('/api/admin/menu/categories') });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'categories'] });
    qc.invalidateQueries({ queryKey: ['public'] });
  };
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.patch('/api/admin/menu/categories/reorder', { ids }),
    onSuccess: invalidate,
  });
  const toggle = useMutation({
    mutationFn: (c: AdminCategory) => api.patch(`/api/admin/menu/categories/${c._id}`, { isActive: !c.isActive }),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: (c: AdminCategory) => api.del(`/api/admin/menu/categories/${c._id}`), onSuccess: invalidate });
  const list = cats.data ?? [];
  const move = (k: number, d: number) => {
    const ids = list.map((c) => c._id);
    const to = k + d;
    if (to < 0 || to >= ids.length) return;
    [ids[k], ids[to]] = [ids[to]!, ids[k]!];
    reorder.mutate(ids);
  };
  const writable = can('menu.write');

  return (
    <>
      <PageHead eyebrow="Menu sections" title="Categories">
        {writable && (
          <button className="btn btn-red" onClick={() => setEditing('new')}>
            Add category
          </button>
        )}
      </PageHead>
      <FormError error={reorder.error ?? toggle.error ?? remove.error} />
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Order</th>
              <th>Category</th>
              <th>Dishes</th>
              <th>Shown</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((c, k) => (
              <tr key={c._id}>
                <td>
                  {writable && (
                    <div className="actions" style={{ justifyContent: 'flex-start' }}>
                      <button className="btn btn-plain btn-sm" aria-label={`Move ${c.name} up`} disabled={k === 0} onClick={() => move(k, -1)}>
                        ↑
                      </button>
                      <button className="btn btn-plain btn-sm" aria-label={`Move ${c.name} down`} disabled={k === list.length - 1} onClick={() => move(k, 1)}>
                        ↓
                      </button>
                    </div>
                  )}
                </td>
                <td>
                  <b>{c.name}</b>
                  {c.description && <div className="muted">{c.description}</div>}
                </td>
                <td>{c.itemCount}</td>
                <td>
                  <span className={`pill ${c.isActive ? 'ok' : 'off'}`}>{c.isActive ? 'On menu' : 'Hidden'}</span>
                </td>
                <td>
                  {writable && (
                    <div className="actions">
                      <button className="btn btn-plain btn-sm" onClick={() => setEditing(c)}>
                        Edit
                      </button>
                      <button className="btn btn-plain btn-sm" onClick={() => toggle.mutate(c)}>
                        {c.isActive ? 'Hide' : 'Show'}
                      </button>
                      <button
                        className="btn btn-plain btn-sm"
                        disabled={!!c.itemCount}
                        title={c.itemCount ? 'Move or delete its dishes first' : undefined}
                        onClick={() => confirm(`Delete ${c.name}?`) && remove.mutate(c)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <CatDialog cat={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={invalidate} />}
    </>
  );
}

function CatDialog({ cat, onClose, onSaved }: { cat: AdminCategory | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(cat?.name ?? '');
  const [description, setDescription] = useState(cat?.description ?? '');
  const save = useMutation({
    mutationFn: () => (cat ? api.patch(`/api/admin/menu/categories/${cat._id}`, { name, description }) : api.post('/api/admin/menu/categories', { name, description })),
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  return (
    <Dialog title={cat ? `Edit ${cat.name}` : 'Add a category'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <FormError error={save.error} />
        <div className="field">
          <label htmlFor="c-name">Name</label>
          <input id="c-name" value={name} required maxLength={80} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="c-desc">Description (optional)</label>
          <input id="c-desc" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
