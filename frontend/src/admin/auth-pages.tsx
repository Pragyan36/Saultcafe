import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { applyServerErrors, Field, FormError } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { Me } from '../types/admin';

export const newPassword = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(200)
  .refine((p) => /[a-zA-Z]/.test(p) && /[^a-zA-Z]/.test(p), 'Mix letters with numbers or symbols.');

function AuthCard({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <div className="auth-wrap">
      <main className="auth-card">
        <img className="logo" src="/media/logo-160.png" alt="SAULT" width={72} height={72} />
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  );
}

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email.'),
  password: z.string().min(1, 'Enter your password.'),
  remember: z.boolean(),
});

export function LoginPage() {
  const { me, setMe } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? '/admin';
  const f = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '', remember: false } });
  const m = useMutation({
    mutationFn: (v: z.infer<typeof loginSchema>) => api.post<{ user: Me }>('/api/auth/login', v),
    onSuccess: (r) => {
      setMe(r.user);
      nav(r.user.mustChangePassword ? '/admin/change-password' : from, { replace: true });
    },
  });
  if (me && !m.isPending) return <Navigate to={me.mustChangePassword ? '/admin/change-password' : '/admin'} replace />;
  return (
    <AuthCard eyebrow="Staff only" title="Sign in">
      <form noValidate onSubmit={f.handleSubmit((v) => m.mutate(v))}>
        <FormError error={m.error} />
        <Field label="Email" type="email" autoComplete="username" reg={f.register('email')} error={f.formState.errors.email} />
        <Field label="Password" type="password" autoComplete="current-password" reg={f.register('password')} error={f.formState.errors.password} />
        <label className="check" style={{ marginBottom: 16 }}>
          <input type="checkbox" {...f.register('remember')} /> Keep me signed in on this device for 30 days
        </label>
        <button className="btn btn-red" disabled={m.isPending}>
          {m.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="below">
        <Link to="/admin/forgot-password">Forgot your password?</Link>
      </p>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const f = useForm({ resolver: zodResolver(z.object({ email: z.string().trim().email('Enter a valid email.') })), defaultValues: { email: '' } });
  const m = useMutation({ mutationFn: (v: { email: string }) => api.post('/api/auth/password/forgot', v) });
  return (
    <AuthCard eyebrow="Staff only" title="Reset password">
      {m.isSuccess ? (
        <div className="form-ok">If that email belongs to a staff account, a reset link is on its way. It works for 30 minutes.</div>
      ) : (
        <form noValidate onSubmit={f.handleSubmit((v) => m.mutate(v))}>
          <FormError error={m.error} />
          <Field label="Email" type="email" autoComplete="username" reg={f.register('email')} error={f.formState.errors.email} />
          <button className="btn btn-red" disabled={m.isPending}>
            Send reset link
          </button>
        </form>
      )}
      <p className="below">
        <Link to="/admin/login">Back to sign in</Link>
      </p>
    </AuthCard>
  );
}

const resetSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match.' });

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const f = useForm({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirm: '' } });
  const m = useMutation({
    mutationFn: (v: z.infer<typeof resetSchema>) => api.post('/api/auth/password/reset', { token, password: v.password }),
    onError: (e) => applyServerErrors(e, f.setError as never),
  });
  return (
    <AuthCard eyebrow="Staff only" title="New password">
      {m.isSuccess ? (
        <>
          <div className="form-ok">Password updated. You can sign in now.</div>
          <Link className="btn btn-red" to="/admin/login">
            Sign in
          </Link>
        </>
      ) : !token ? (
        <div className="form-error">This reset link is missing its token. Request a new one.</div>
      ) : (
        <form noValidate onSubmit={f.handleSubmit((v) => m.mutate(v))}>
          <FormError error={m.error} />
          <Field label="New password" type="password" autoComplete="new-password" hint="At least 10 characters, letters and numbers or symbols." reg={f.register('password')} error={f.formState.errors.password} />
          <Field label="Confirm password" type="password" autoComplete="new-password" reg={f.register('confirm')} error={f.formState.errors.confirm} />
          <button className="btn btn-red" disabled={m.isPending}>
            Save password
          </button>
        </form>
      )}
    </AuthCard>
  );
}

const changeSchema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match.' });

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { setMe } = useAuth();
  const [saved, setSaved] = useState(false);
  const f = useForm({ resolver: zodResolver(changeSchema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const m = useMutation({
    mutationFn: (v: z.infer<typeof changeSchema>) =>
      api.post<{ user: Me }>('/api/auth/password/change', { currentPassword: v.currentPassword, newPassword: v.newPassword }),
    onSuccess: (r) => {
      setMe(r.user);
      setSaved(true);
      f.reset();
      onDone?.();
    },
    onError: (e) => applyServerErrors(e, f.setError as never),
  });
  return (
    <form noValidate onSubmit={f.handleSubmit((v) => m.mutate(v))}>
      {saved && <div className="form-ok">Password changed. Other devices have been signed out.</div>}
      <FormError error={m.error} />
      <Field label="Current password" type="password" autoComplete="current-password" reg={f.register('currentPassword')} error={f.formState.errors.currentPassword} />
      <Field label="New password" type="password" autoComplete="new-password" hint="At least 10 characters, letters and numbers or symbols." reg={f.register('newPassword')} error={f.formState.errors.newPassword} />
      <Field label="Confirm new password" type="password" autoComplete="new-password" reg={f.register('confirm')} error={f.formState.errors.confirm} />
      <button className="btn btn-red" disabled={m.isPending}>
        Change password
      </button>
    </form>
  );
}

export function ForcedChangePasswordPage() {
  const { me, loading } = useAuth();
  const nav = useNavigate();
  if (loading) return null;
  if (!me) return <Navigate to="/admin/login" replace />;
  return (
    <AuthCard eyebrow={`Welcome, ${me.name}`} title="Set your password">
      <p className="muted" style={{ marginBottom: 16, textAlign: 'center' }}>
        Choose your own password before using the admin panel.
      </p>
      <ChangePasswordForm onDone={() => nav('/admin', { replace: true })} />
    </AuthCard>
  );
}
