import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Dialog, FormError, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api } from '../services/api';
import type { PermissionT, RoleT } from '../types/admin';

export function RolesPage() {
  return (
    <RequirePerm perm="roles.read">
      <RolesInner />
    </RequirePerm>
  );
}

function RolesInner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<RoleT | 'new' | null>(null);
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api.get<RoleT[]>('/api/admin/roles') });
  const perms = useQuery({ queryKey: ['admin', 'permissions'], queryFn: () => api.get<PermissionT[]>('/api/admin/roles/permissions') });
  const remove = useMutation({
    mutationFn: (r: RoleT) => api.del(`/api/admin/roles/${r._id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'roles'] }),
  });
  const writable = can('roles.write');

  return (
    <>
      <PageHead eyebrow="Who can do what" title="Roles & permissions">
        {writable && (
          <button className="btn btn-red" onClick={() => setEditing('new')}>
            New role
          </button>
        )}
      </PageHead>
      <FormError error={remove.error} />
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Role</th>
              <th>Permissions</th>
              <th>Staff</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {roles.data?.map((r) => (
              <tr key={r._id}>
                <td>
                  <b>{r.name}</b> {r.isSystem && <span className="pill">Built-in</span>}
                  <div className="muted">{r.description}</div>
                </td>
                <td className="muted">
                  {r.name === 'Owner' ? 'Everything' : `${r.permissions.length} of ${perms.data?.length ?? '…'}`}
                </td>
                <td>{r.userCount ?? 0}</td>
                <td>
                  {writable && r.name !== 'Owner' && (
                    <div className="actions">
                      <button className="btn btn-plain btn-sm" onClick={() => setEditing(r)}>
                        Edit
                      </button>
                      {!r.isSystem && (
                        <button
                          className="btn btn-plain btn-sm"
                          onClick={() => confirm(`Delete the ${r.name} role?`) && remove.mutate(r)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && perms.data && (
        <RoleDialog role={editing === 'new' ? null : editing} perms={perms.data} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function RoleDialog({ role, perms, onClose }: { role: RoleT | null; perms: PermissionT[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [selected, setSelected] = useState(() => new Set(role?.permissions ?? []));
  const groups = useMemo(() => {
    const m = new Map<string, PermissionT[]>();
    perms.forEach((p) => m.set(p.group, [...(m.get(p.group) ?? []), p]));
    return [...m.entries()];
  }, [perms]);
  const m = useMutation({
    mutationFn: () => {
      const body = { description, permissions: [...selected], ...(role?.isSystem ? {} : { name }) };
      return role ? api.patch(`/api/admin/roles/${role._id}`, body) : api.post('/api/admin/roles', body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
      onClose();
    },
  });
  const flip = (k: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <Dialog title={role ? `Edit ${role.name}` : 'New role'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <FormError error={m.error} />
        <div className="field">
          <label htmlFor="role-name">Name</label>
          <input id="role-name" value={name} disabled={role?.isSystem} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} />
        </div>
        <div className="field">
          <label htmlFor="role-desc">Description</label>
          <input id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
        </div>
        {groups.map(([group, list]) => (
          <fieldset key={group} className="perm-group" style={{ border: 0, margin: 0, borderTop: '1px dashed var(--line)' }}>
            <h3>{group}</h3>
            {list.map((p) => (
              <label key={p.key} className="check">
                <input type="checkbox" checked={selected.has(p.key)} onChange={() => flip(p.key)} />
                <span>{p.description}</span>
              </label>
            ))}
          </fieldset>
        ))}
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={m.isPending}>
            Save role
          </button>
        </div>
      </form>
    </Dialog>
  );
}
