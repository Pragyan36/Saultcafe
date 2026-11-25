import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { fmtDateTime, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { AuditEntry } from '../types/admin';

interface Dashboard {
  generatedAt: string;
  widgets: {
    staff?: { active: number };
    recentActivity?: AuditEntry[];
    [k: string]: unknown;
  };
}

export function DashboardPage() {
  const { me } = useAuth();
  const q = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: () => api.get<Dashboard>('/api/admin/dashboard'), refetchInterval: 60_000 });
  const w = q.data?.widgets;
  return (
    <>
      <PageHead eyebrow={`Hello, ${me?.name.split(' ')[0] ?? ''}`} title="Dashboard" />
      {q.isError && <div className="form-error">Could not load the dashboard.</div>}
      <div className="grid-stats">
        {w?.staff && (
          <div className="card stat">
            <b>{w.staff.active}</b>
            <span>Active staff accounts</span>
          </div>
        )}
      </div>
      {w?.recentActivity && (
        <section className="card">
          <div className="page-head" style={{ marginBottom: 10 }}>
            <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1.05rem' }}>Recent admin activity</h2>
            <Link to="/admin/audit-logs" className="btn btn-plain btn-sm">
              Full audit log
            </Link>
          </div>
          {w.recentActivity.length === 0 ? (
            <p className="muted">No changes yet.</p>
          ) : (
            <table className="t">
              <tbody>
                {w.recentActivity.map((a) => (
                  <tr key={a._id}>
                    <td>{a.action}</td>
                    <td className="muted">{a.actorEmail ?? 'system'}</td>
                    <td className="muted">{fmtDateTime(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {q.isSuccess && !w?.staff && !w?.recentActivity && (
        <div className="card empty-state">Sales, orders and reservations will appear here as those sections go live.</div>
      )}
    </>
  );
}
