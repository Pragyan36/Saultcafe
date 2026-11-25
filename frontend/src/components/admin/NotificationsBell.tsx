import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useStaffRealtime } from '../../hooks/useRealtime';
import { api } from '../../services/api';
import { fmtDateTime } from './ui';

interface Note {
  _id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}

export function NotificationsBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'notifications'], queryFn: () => api.get<{ unread: number; items: Note[] }>('/api/admin/notifications'), refetchInterval: 60_000 });
  useStaffRealtime(true, (n) => {
    setToast(n.title);
    setTimeout(() => setToast(null), 6000);
  });
  const readAll = useMutation({ mutationFn: () => api.post('/api/admin/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'notifications'] }) });
  const readOne = (id: string) => api.post(`/api/admin/notifications/${id}/read`).then(() => qc.invalidateQueries({ queryKey: ['admin', 'notifications'] }));
  const unread = q.data?.unread ?? 0;

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn btn-plain btn-sm"
        style={{ width: '100%', background: 'transparent', color: 'var(--white)', borderColor: 'var(--line-d)', justifyContent: 'space-between' }}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Notifications {unread > 0 && <span className="pill red">{unread}</span>}
      </button>
      {open && (
        <div className="card" style={{ position: 'absolute', zIndex: 60, left: 0, top: 'calc(100% + 6px)', width: 340, maxHeight: 420, overflow: 'auto', color: 'var(--ink)', padding: 12 }}>
          <div className="row-btns" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <b>Notifications</b>
            {unread > 0 && (
              <button className="link-btn" onClick={() => readAll.mutate()}>
                Mark all read
              </button>
            )}
          </div>
          {q.data?.items.length === 0 && <p className="muted">Nothing yet.</p>}
          {q.data?.items.map((n) => (
            <Link
              key={n._id}
              to={n.link || '/admin'}
              onClick={() => {
                setOpen(false);
                if (!n.read) void readOne(n._id);
              }}
              style={{ display: 'block', textDecoration: 'none', padding: '8px 6px', borderBottom: '1px dashed var(--line)', fontWeight: n.read ? 400 : 700 }}
            >
              {n.title}
              {n.body && <div className="muted" style={{ fontWeight: 400, fontSize: '.85rem' }}>{n.body}</div>}
              <div className="muted" style={{ fontWeight: 400, fontSize: '.75rem' }}>{fmtDateTime(n.createdAt)}</div>
            </Link>
          ))}
        </div>
      )}
      {toast && (
        <div role="status" className="card" style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 70, background: 'var(--ink)', color: 'var(--white)', maxWidth: 360, fontWeight: 700 }}>
          {toast}
        </div>
      )}
    </div>
  );
}
