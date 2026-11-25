import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MoneyInput } from '../components/admin/MoneyInput';
import { Dialog, FormError, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api } from '../services/api';
import type { AdminChoice, AdminOptionGroup } from '../types/menuAdmin';
import { money } from '../utils/money';

export function OptionGroupsPage() {
  return (
    <RequirePerm perm="menu.read">
      <GroupsInner />
    </RequirePerm>
  );
}

function GroupsInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AdminOptionGroup | 'new' | null>(null);
  const groups = useQuery({ queryKey: ['admin', 'option-groups'], queryFn: () => api.get<AdminOptionGroup[]>('/api/admin/menu/option-groups') });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'option-groups'] });
    qc.invalidateQueries({ queryKey: ['public'] });
  };
  const remove = useMutation({ mutationFn: (g: AdminOptionGroup) => api.del(`/api/admin/menu/option-groups/${g._id}`), onSuccess: invalidate });
  const writable = can('menu.write');
  const rule = (g: AdminOptionGroup) =>
    g.minSelect === 0 ? (g.maxSelect === 1 ? 'Optional, pick one' : `Optional, up to ${g.maxSelect}`) : g.maxSelect === g.minSelect ? `Required, pick ${g.minSelect}` : `Pick ${g.minSelect}–${g.maxSelect}`;

  return (
    <>
      <PageHead eyebrow="Add-ons & choices" title="Options">
        {writable && (
          <button className="btn btn-red" onClick={() => setEditing('new')}>
            Add option group
          </button>
        )}
      </PageHead>
      <FormError error={remove.error} />
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Group</th>
              <th>Rule</th>
              <th>Choices</th>
              <th>Used on</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {groups.data?.map((g) => (
              <tr key={g._id}>
                <td>
                  <b>{g.name}</b>
                  {g.internalName && <div className="muted">{g.internalName}</div>}
                </td>
                <td>{rule(g)}</td>
                <td className="muted">
                  {g.choices.map((c) => `${c.name}${c.priceCents ? ` +${money(c.priceCents)}` : ''}${c.isAvailable ? '' : ' (off)'}`).join(', ')}
                </td>
                <td>{g.itemCount} dishes</td>
                <td>
                  {writable && (
                    <div className="actions">
                      <button className="btn btn-plain btn-sm" onClick={() => setEditing(g)}>
                        Edit
                      </button>
                      <button
                        className="btn btn-plain btn-sm"
                        disabled={!!g.itemCount}
                        title={g.itemCount ? 'Remove it from its dishes first' : undefined}
                        onClick={() => confirm(`Delete ${g.name}?`) && remove.mutate(g)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {groups.data?.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-state">
                  No option groups yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editing && <GroupDialog group={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={invalidate} />}
    </>
  );
}

function GroupDialog({ group, onClose, onSaved }: { group: AdminOptionGroup | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [internalName, setInternal] = useState(group?.internalName ?? '');
  const [minSelect, setMin] = useState(group?.minSelect ?? 0);
  const [maxSelect, setMax] = useState(group?.maxSelect ?? 1);
  const [choices, setChoices] = useState<AdminChoice[]>(
    group?.choices.map(({ _id, name, priceCents, isAvailable }) => ({ _id, name, priceCents, isAvailable })) ?? [{ name: '', priceCents: 0, isAvailable: true }],
  );
  const save = useMutation({
    mutationFn: () => {
      const body = { name, internalName, minSelect, maxSelect, choices };
      return group ? api.put(`/api/admin/menu/option-groups/${group._id}`, body) : api.post('/api/admin/menu/option-groups', body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const upd = (k: number, patch: Partial<AdminChoice>) => setChoices((cs) => cs.map((c, j) => (j === k ? { ...c, ...patch } : c)));

  return (
    <Dialog title={group ? `Edit ${group.name}` : 'Add option group'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <FormError error={save.error} />
        <div className="field">
          <label htmlFor="g-name">Name customers see</label>
          <input id="g-name" value={name} required maxLength={80} placeholder="e.g. Sauce" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="g-int">Admin label (optional)</label>
          <input id="g-int" value={internalName} maxLength={80} placeholder="e.g. Specials sauce" onChange={(e) => setInternal(e.target.value)} />
        </div>
        <div className="toolbar">
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Must pick at least</span>
            <input type="number" min={0} max={20} value={minSelect} onChange={(e) => setMin(+e.target.value)} />
          </label>
          <label className="field" style={{ margin: 0 }}>
            <span style={{ fontWeight: 700, fontSize: '.85rem' }}>Can pick up to</span>
            <input type="number" min={1} max={20} value={maxSelect} onChange={(e) => setMax(+e.target.value)} />
          </label>
        </div>
        <fieldset className="perm-group" style={{ border: 0, margin: 0, borderTop: '1px dashed var(--line)' }}>
          <h3>Choices</h3>
          {choices.map((c, k) => (
            <div key={k} className="toolbar" style={{ marginBottom: 8 }}>
              <input aria-label="Choice name" value={c.name} required maxLength={80} placeholder="e.g. Mushroom sauce" onChange={(e) => upd(k, { name: e.target.value })} />
              <MoneyInput compact label="Extra charge" cents={c.priceCents} onChange={(p) => upd(k, { priceCents: p })} />
              <label className="check">
                <input type="checkbox" checked={c.isAvailable} onChange={(e) => upd(k, { isAvailable: e.target.checked })} /> Available
              </label>
              {choices.length > 1 && (
                <button type="button" className="btn btn-plain btn-sm" onClick={() => setChoices((cs) => cs.filter((_, j) => j !== k))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn btn-plain btn-sm" onClick={() => setChoices((cs) => [...cs, { name: '', priceCents: 0, isAvailable: true }])}>
            Add choice
          </button>
        </fieldset>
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
