import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { FieldError, UseFormRegisterReturn } from 'react-hook-form';
import { ApiError } from '../../services/api';

export function Field(props: {
  label: string;
  reg: UseFormRegisterReturn;
  error?: FieldError | string;
  type?: string;
  hint?: string;
  autoComplete?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const msg = typeof props.error === 'string' ? props.error : props.error?.message;
  const isPassword = props.type === 'password';
  const input = (
    <input
      id={id}
      type={isPassword && shown ? 'text' : (props.type ?? 'text')}
      autoComplete={props.autoComplete}
      placeholder={props.placeholder}
      aria-invalid={!!msg}
      aria-describedby={msg ? `${id}-err` : undefined}
      {...props.reg}
    />
  );
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {isPassword ? (
        <div className="pw-wrap">
          {input}
          <button
            type="button"
            className="pw-eye"
            onClick={() => setShown((s) => !s)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            title={shown ? 'Hide password' : 'Show password'}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
              {shown && <line x1="3" y1="3" x2="21" y2="21" />}
            </svg>
          </button>
        </div>
      ) : (
        input
      )}
      {props.hint && !msg && <span className="hint">{props.hint}</span>}
      {msg && (
        <span className="err" id={`${id}-err`}>
          {msg}
        </span>
      )}
    </div>
  );
}

export function SelectField(props: {
  label: string;
  reg: UseFormRegisterReturn;
  error?: FieldError;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      <select id={id} {...props.reg}>
        {props.children}
      </select>
      {props.error?.message && <span className="err">{props.error.message}</span>}
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus();
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="dialog-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  return (
    <div className="pager">
      <button className="btn btn-plain btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="muted">
        Page {page} of {pages}
      </span>
      <button className="btn btn-plain btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

export function PageHead({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
      </div>
      {children && <div className="row-btns">{children}</div>}
    </div>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
  return (
    <div className="form-error" role="alert">
      {msg}
    </div>
  );
}

/** Copy server-side field errors onto react-hook-form fields. */
export function applyServerErrors(err: unknown, setError: (name: never, e: { message: string }) => void) {
  if (err instanceof ApiError && err.fields) {
    for (const [k, v] of Object.entries(err.fields)) setError(k as never, { message: v });
  }
}

export const fmtDateTime = (s?: string) =>
  s
    ? new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Australia/Hobart' }).format(new Date(s))
    : '—';
