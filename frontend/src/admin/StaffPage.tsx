import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { applyServerErrors, Dialog, Field, FormError, fmtDateTime, PageHead, Pager, SelectField } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api, qs } from '../services/api';
import type { Paged, RoleT, StaffUser } from '../types/admin';
import { newPassword } from './auth-pages';

const roleName = (u: StaffUser) => (typeof u.role === 'string' ? '' : u.role.name);
const roleId = (u: StaffUser) => (typeof u.role === 'string' ? u.role : u.role._id);

export function StaffPage() {
  return (
    <RequirePerm perm="staff.read">
      <StaffInner />
    </RequirePerm>
  );
}

function StaffInner() {
  const { me, can } = useAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<StaffUser | 'new' | null>(null);
  const [resetting, setResetting] = useState<StaffUser | null>(null);

  const list = useQuery({
    queryKey: ['admin', 'staff', page, q],
    queryFn: () => api.get<Paged<StaffUser>>(`/api/admin/staff${qs({ page, limit: 20, q })}`),
    placeholderData: keepPreviousData,
  });
  const roles = useQuery({ queryKey: ['admin', 'roles'], queryFn: () => api.get<RoleT[]>('/api/admin/roles'), enabled: can('roles.read') });

  const toggle = useMutation({
    mutationFn: (u: StaffUser) => api.patch(`/api/admin/staff/${u._id}`, { isActive: !u.isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'staff'] }),
  });
  const remove = useMutation({
    mutationFn: (u: StaffUser) => api.del(`/api/admin/staff/${u._id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'staff'] }),
  });
  const writable = can('staff.write');

  return (
    <>
      <PageHead eyebrow="Your team" title="Staff">
        {writable && (
          <button className="btn btn-red" onClick={() => setEditing('new')}>
            Add staff
          </button>
        )}
      </PageHead>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Search name or email"
          aria-label="Search staff"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </div>
      <FormError error={toggle.error ?? remove.error} />
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Last sign-in</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data?.items.map((u) => {
              const self = u._id === me?.id;
              return (
                <tr key={u._id}>
                  <td>
                    <b>{u.name}</b> {self && <span className="pill">You</span>}
                  </td>
                  <td>{u.email}</td>
                  <td>{roleName(u)}</td>
                  <td>
                    <span className={`pill ${u.isActive ? 'ok' : 'off'}`}>{u.isActive ? 'Active' : 'Disabled'}</span>{' '}
                    {u.mustChangePassword && <span className="pill">Temp password</span>}
                  </td>
                  <td className="muted">{fmtDateTime(u.lastLoginAt)}</td>
                  <td>
                    {writable && !self && (
                      <div className="actions">
                        <button className="btn btn-plain btn-sm" onClick={() => setEditing(u)}>
                          Edit
                        </button>
                        <button className="btn btn-plain btn-sm" onClick={() => setResetting(u)}>
                          Set password
                        </button>
                        <button className="btn btn-plain btn-sm" disabled={toggle.isPending} onClick={() => toggle.mutate(u)}>
                          {u.isActive ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          className="btn btn-plain btn-sm"
                          onClick={() => confirm(`Delete ${u.name}'s account? They will lose access immediately.`) && remove.mutate(u)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {list.data?.items.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-state">
                  No staff found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {list.data && <Pager page={page} limit={list.data.limit} total={list.data.total} onPage={setPage} />}
      {editing && <StaffDialog user={editing === 'new' ? null : editing} roles={roles.data ?? []} onClose={() => setEditing(null)} />}
      {resetting && <TempPasswordDialog user={resetting} onClose={() => setResetting(null)} />}
    </>
  );
}

const createSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(100),
  email: z.string().trim().email('Enter a valid email.'),
  roleId: z.string().min(1, 'Choose a role.'),
  temporaryPassword: newPassword,
});
const editSchema = z.object({ name: z.string().trim().min(1, 'Enter a name.').max(100), roleId: z.string().min(1) });

function StaffDialog({ user, roles, onClose }: { user: StaffUser | null; roles: RoleT[]; onClose: () => void }) {
  const qc = useQueryClient();
  const isNew = !user;
  const f = useForm<z.infer<typeof createSchema>>({
    resolver: zodResolver((isNew ? createSchema : editSchema) as typeof createSchema),
    defaultValues: { name: user?.name ?? '', email: user?.email ?? '', roleId: user ? roleId(user) : '', temporaryPassword: '' },
  });
  const m = useMutation({
    mutationFn: (v: z.infer<typeof createSchema>) =>
      isNew ? api.post('/api/admin/staff', v) : api.patch(`/api/admin/staff/${user!._id}`, { name: v.name, roleId: v.roleId }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
      onClose();
    },
    onError: (e) => applyServerErrors(e, f.setError as never),
  });
  return (
    <Dialog title={isNew ? 'Add staff member' : `Edit ${user!.name}`} onClose={onClose}>
      <form noValidate onSubmit={f.handleSubmit((v) => m.mutate(v))}>
        <FormError error={m.error} />
        <Field label="Name" reg={f.register('name')} error={f.formState.errors.name} />
        {isNew && <Field label="Email" type="email" reg={f.register('email')} error={f.formState.errors.email} />}
        <SelectField label="Role" reg={f.register('roleId')} error={f.formState.errors.roleId}>
          <option value="">Choose a role…</option>
          {roles.map((r) => (
            <option key={r._id} value={r._id}>
              {r.name}
            </option>
          ))}
        </SelectField>
        {isNew && (
          <Field
            label="Temporary password"
            type="password"
            autoComplete="new-password"
            hint="Share it with them privately. They must change it when they first sign in."
            reg={f.register('temporaryPassword')}
            error={f.formState.errors.temporaryPassword}
          />
        )}
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={m.isPending}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function TempPasswordDialog({ user, onClose }: { user: StaffUser; onClose: () => void }) {
  const qc = useQueryClient();
  const f = useForm({ resolver: zodResolver(z.object({ temporaryPassword: newPassword })), defaultValues: { temporaryPassword: '' } });
  const m = useMutation({
    mutationFn: (v: { temporaryPassword: string }) => api.post(`/api/admin/staff/${user._id}/temporary-password`, v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'staff'] });
      onClose();
    },
    onError: (e) => applyServerErrors(e, f.setError as never),
  });
  return (
    <Dialog title={`Set a temporary password for ${user.name}`} onClose={onClose}>
      <form noValidate onSubmit={f.handleSubmit((v) => m.mutate(v))}>
        <p className="muted" style={{ marginBottom: 14 }}>
          This signs them out everywhere and unlocks the account. They must choose a new password at next sign-in.
        </p>
        <FormError error={m.error} />
        <Field label="Temporary password" type="password" autoComplete="new-password" reg={f.register('temporaryPassword')} error={f.formState.errors.temporaryPassword} />
        <div className="row-btns">
          <button type="button" className="btn btn-plain" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-red" disabled={m.isPending}>
            Set password
          </button>
        </div>
      </form>
    </Dialog>
  );
}
