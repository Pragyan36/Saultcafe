import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { FormError, PageHead } from '../components/admin/ui';
import { useAuth } from '../hooks/useAuth';
import { RequirePerm } from '../layouts/AdminLayout';
import { api, ApiError } from '../services/api';

/** Whole RestaurantSettings document as the API returns it. */
export type AdminSettings = Record<string, any>;
const STRIP = ['_id', 'key', 'createdAt', 'updatedAt', '__v'];

export function useAdminSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api.get<AdminSettings>('/api/admin/settings') });
  const save = useMutation({
    mutationFn: (s: AdminSettings) => {
      const body = Object.fromEntries(Object.entries(s).filter(([k]) => !STRIP.includes(k)));
      // Sub-documents carry Mongo _ids the API doesn't accept.
      if (body.ordering?.deliverySuburbs) body.ordering = { ...body.ordering, deliverySuburbs: body.ordering.deliverySuburbs.map(({ _id, ...d }: any) => d) };
      return api.put<AdminSettings>('/api/admin/settings', body);
    },
    onSuccess: (s) => {
      qc.setQueryData(['admin', 'settings'], s);
      qc.invalidateQueries({ queryKey: ['public'] });
    },
  });
  return { q, save };
}

export function SField({ label, value, onChange, hint, type = 'text', err }: { label: string; value: string; onChange: (v: string) => void; hint?: string; type?: string; err?: string }) {
  const id = 'set-' + label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      {hint && !err && <span className="hint">{hint}</span>}
      {err && <span className="err">{err}</span>}
    </div>
  );
}
export const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="card" style={{ marginBottom: 18 }}>
    <h2 style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '1rem', marginBottom: 14 }}>{title}</h2>
    {children}
  </section>
);

export function SettingsPage() {
  return (
    <RequirePerm perm="settings.read">
      <SettingsInner />
    </RequirePerm>
  );
}

function SettingsInner() {
  const { can } = useAuth();
  const { q, save } = useAdminSettings();
  const [s, setS] = useState<AdminSettings | null>(null);
  useEffect(() => {
    if (q.data) setS(q.data);
  }, [q.data]);
  if (!s) return <PageHead eyebrow="Business details" title="Restaurant settings" />;
  const fe = save.error instanceof ApiError ? save.error.fields ?? {} : {};
  const set = (path: string, v: unknown) =>
    setS((cur) => {
      const next = structuredClone(cur!);
      const keys = path.split('.');
      let o = next;
      keys.slice(0, -1).forEach((k) => (o = o[k] ??= {}));
      o[keys.at(-1)!] = v;
      return next;
    });
  const w = can('settings.write');

  return (
    <>
      <PageHead eyebrow="Business details" title="Restaurant settings" />
      <FormError error={save.error} />
      <fieldset disabled={!w} style={{ border: 0, padding: 0, margin: 0 }}>
        <Card title="Business">
          <SField label="Business name" value={s.name} onChange={(v) => set('name', v)} err={fe.name} />
          <SField label="Short name (logo alt text, nav)" value={s.shortName} onChange={(v) => set('shortName', v)} />
          <SField label="Suburb / locality shown in the footer" value={s.locality} onChange={(v) => set('locality', v)} />
          <SField label="Footer tagline" value={s.tagline} onChange={(v) => set('tagline', v)} />
          <SField label="Legal business name (receipts)" value={s.legalName} onChange={(v) => set('legalName', v)} />
          <SField label="ABN" value={s.abn} onChange={(v) => set('abn', v)} />
        </Card>
        <Card title="Address & contact">
          <SField label="Street address" value={s.address.line1} onChange={(v) => set('address.line1', v)} />
          <div className="toolbar">
            <SField label="Suburb" value={s.address.suburb} onChange={(v) => set('address.suburb', v)} />
            <SField label="State" value={s.address.state} onChange={(v) => set('address.state', v)} />
            <SField label="Postcode" value={s.address.postcode} onChange={(v) => set('address.postcode', v)} />
          </div>
          <SField label="Phone" value={s.phone} onChange={(v) => set('phone', v)} />
          <SField label="Email (receives contact form, order and booking alerts)" type="email" value={s.email} onChange={(v) => set('email', v)} err={fe.email} />
          <SField label="Time zone" value={s.timezone} onChange={(v) => set('timezone', v)} hint="e.g. Australia/Hobart" err={fe.timezone} />
        </Card>
        <Card title="Links">
          <SField label="Facebook page" value={s.socials.facebook} onChange={(v) => set('socials.facebook', v)} err={fe['socials.facebook']} hint="Full https:// link. Leave empty to hide." />
          <SField label="Instagram" value={s.socials.instagram} onChange={(v) => set('socials.instagram', v)} err={fe['socials.instagram']} />
          <SField label="TikTok" value={s.socials.tiktok} onChange={(v) => set('socials.tiktok', v)} err={fe['socials.tiktok']} />
          <SField label="Google Business profile" value={s.socials.google} onChange={(v) => set('socials.google', v)} err={fe['socials.google']} />
          <SField
            label="Google Maps embed link (optional)"
            value={s.mapsEmbedUrl}
            onChange={(v) => set('mapsEmbedUrl', v)}
            err={fe.mapsEmbedUrl}
            hint='In Google Maps: Share → Embed a map → copy only the src="…" link. Empty = map from your address.'
          />
          <SField label="Other ordering link (shown while online ordering is off)" value={s.externalOrderingUrl} onChange={(v) => set('externalOrderingUrl', v)} err={fe.externalOrderingUrl} />
        </Card>
        <Card title="Reservations">
          <label className="check" style={{ marginBottom: 12 }}>
            <input type="checkbox" checked={!!s.reservations.enabled} onChange={(e) => set('reservations.enabled', e.target.checked)} />
            <span>Take bookings on the website</span>
          </label>
          <div className="toolbar">
            <NumField label="Seats available at any one time" value={s.reservations.capacityPerSlot} onChange={(v) => set('reservations.capacityPerSlot', v)} />
            <NumField label="Largest group bookable online" value={s.reservations.maxPartySize} onChange={(v) => set('reservations.maxPartySize', v)} />
          </div>
          <div className="toolbar">
            <NumField label="Table time (minutes)" value={s.reservations.durationMin} onChange={(v) => set('reservations.durationMin', v)} />
            <NumField label="Booking slots every (minutes)" value={s.reservations.slotMin} onChange={(v) => set('reservations.slotMin', v)} />
          </div>
          <div className="toolbar">
            <NumField label="Minimum notice (minutes)" value={s.reservations.leadMin} onChange={(v) => set('reservations.leadMin', v)} />
            <NumField label="Book up to (days ahead)" value={s.reservations.maxDaysAhead} onChange={(v) => set('reservations.maxDaysAhead', v)} />
          </div>
          <label className="check">
            <input type="checkbox" checked={!!s.reservations.autoConfirm} onChange={(e) => set('reservations.autoConfirm', e.target.checked)} />
            <span>Confirm bookings automatically (otherwise staff approve each one)</span>
          </label>
        </Card>
      </fieldset>
      {w && (
        <div className="row-btns" style={{ position: 'sticky', bottom: 0, background: 'var(--soft)', padding: '12px 0' }}>
          {save.isSuccess && <span className="pill ok">Saved</span>}
          <button className="btn btn-red" disabled={save.isPending} onClick={() => save.mutate(s)}>
            Save settings
          </button>
        </div>
      )}
    </>
  );
}

export function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = 'num-' + label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" min={0} value={value ?? 0} onChange={(e) => onChange(Math.max(0, Math.round(+e.target.value || 0)))} />
    </div>
  );
}
