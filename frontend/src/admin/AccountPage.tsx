import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { FormError, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import { ChangePasswordForm } from './auth-pages';

export function AccountPage() {
  const { me, setMe } = useAuth();
  const nav = useNavigate();
  const all = useMutation({
    mutationFn: () => api.post('/api/auth/logout-all'),
    onSuccess: () => {
      setMe(null);
      nav('/admin/login', { replace: true });
    },
  });
  return (
    <>
      <PageHead eyebrow={me?.email ?? ''} title="My account" />
      <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', alignItems: 'start' }}>
        <section className="card">
          <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1.05rem', marginBottom: 14 }}>Change password</h2>
          <ChangePasswordForm />
        </section>
        <section className="card">
          <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1.05rem', marginBottom: 8 }}>Sessions</h2>
          <p className="muted" style={{ marginBottom: 14 }}>
            Signed in on a shared or lost device? Sign out of every device, including this one.
          </p>
          <FormError error={all.error} />
          <button className="btn btn-dark" disabled={all.isPending} onClick={() => all.mutate()}>
            Sign out everywhere
          </button>
        </section>
      </div>
    </>
  );
}
