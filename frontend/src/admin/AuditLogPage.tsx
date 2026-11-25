import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import { fmtDateTime, PageHead, Pager } from '../components/admin/ui';
import { RequirePerm } from '../layouts/AdminLayout';
import { api, qs } from '../services/api';
import type { AuditEntry, Paged } from '../types/admin';

const ENTITIES = ['', 'User', 'Role'];

export function AuditLogPage() {
  return (
    <RequirePerm perm="audit.read">
      <AuditInner />
    </RequirePerm>
  );
}

function AuditInner() {
  const [page, setPage] = useState(1);
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['admin', 'audit', page, entity, action],
    queryFn: () => api.get<Paged<AuditEntry>>(`/api/admin/audit-logs${qs({ page, limit: 30, entity, action })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHead eyebrow="Every change, recorded" title="Audit log" />
      <div className="toolbar">
        <select aria-label="Filter by type" value={entity} onChange={(e) => (setEntity(e.target.value), setPage(1))}>
          {ENTITIES.map((e) => (
            <option key={e} value={e}>
              {e || 'All types'}
            </option>
          ))}
        </select>
        <input
          type="search"
          placeholder="Action starts with… e.g. auth."
          aria-label="Filter by action"
          value={action}
          onChange={(e) => (setAction(e.target.value), setPage(1))}
        />
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
              <th>Item</th>
              <th>IP</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {q.data?.items.map((a) => (
              <Fragment key={a._id}>
                <tr>
                  <td className="muted">{fmtDateTime(a.createdAt)}</td>
                  <td>{a.actorEmail || 'system'}</td>
                  <td>
                    <code>{a.action}</code>
                  </td>
                  <td className="muted">
                    {a.entity} {a.entityId?.slice(-6)}
                  </td>
                  <td className="muted">{a.ip}</td>
                  <td>
                    {(a.before !== undefined || a.after !== undefined) && (
                      <button className="btn btn-plain btn-sm" onClick={() => setOpen(open === a._id ? null : a._id)}>
                        {open === a._id ? 'Hide' : 'Details'}
                      </button>
                    )}
                  </td>
                </tr>
                {open === a._id && (
                  <tr>
                    <td colSpan={6}>
                      <pre style={{ whiteSpace: 'pre-wrap', fontSize: '.8rem', margin: 0 }}>
                        {JSON.stringify({ before: a.before, after: a.after }, null, 2)}
                      </pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {q.data?.items.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-state">
                  Nothing recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {q.data && <Pager page={page} limit={q.data.limit} total={q.data.total} onPage={setPage} />}
    </>
  );
}
