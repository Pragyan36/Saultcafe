import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, ApiError } from '../../services/api';
import type { Paged } from '../../types/admin';
import { Dialog } from './ui';

export interface Asset {
  _id: string;
  url: string;
  kind: 'image' | 'video';
  alt: string;
  width?: number;
  height?: number;
  originalName?: string;
  isProtected?: boolean;
}

export const useAssets = (kind?: 'image' | 'video') =>
  useQuery({
    queryKey: ['admin', 'assets', kind ?? 'all'],
    queryFn: () => api.get<Paged<Asset>>(`/api/admin/uploads?limit=100${kind ? `&kind=${kind}` : ''}`),
  });

export function useUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post<Asset>('/api/admin/uploads', fd);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'assets'] }),
  });
}

export function UploadButton({ accept, onUploaded, label = 'Upload' }: { accept: string; onUploaded: (a: Asset) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const up = useUpload();
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) up.mutate(f, { onSuccess: onUploaded });
          e.target.value = '';
        }}
      />
      <button type="button" className="btn btn-plain btn-sm" disabled={up.isPending} onClick={() => input.current?.click()}>
        {up.isPending ? 'Uploading…' : label}
      </button>
      {up.error && <span className="err">{up.error instanceof ApiError ? up.error.message : 'Upload failed.'}</span>}
    </>
  );
}

export function Thumb({ a, size = 64 }: { a?: Pick<Asset, 'url' | 'kind' | 'alt'> | null; size?: number }) {
  if (!a) return <span className="muted">None</span>;
  const style = { width: size, height: size, objectFit: 'cover' as const, borderRadius: 8, background: 'var(--soft)' };
  return a.kind === 'video' ? <video src={a.url} muted style={style} /> : <img src={a.url} alt={a.alt} style={style} />;
}

/** Pick an image/video: upload a new one or choose from the library. `value` is an asset id. */
export function MediaPicker({
  label,
  value,
  onChange,
  kind = 'image',
  allowNone = true,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (id: string | null, asset?: Asset) => void;
  kind?: 'image' | 'video';
  allowNone?: boolean;
}) {
  const assets = useAssets(kind);
  const [open, setOpen] = useState(false);
  const current = assets.data?.items.find((a) => a._id === value);
  const accept = kind === 'image' ? 'image/jpeg,image/png,image/webp,image/avif' : 'video/mp4,video/webm,video/quicktime';
  return (
    <div className="field">
      <span style={{ fontWeight: 700, fontSize: '.85rem' }}>{label}</span>
      <div className="toolbar" style={{ margin: 0 }}>
        <Thumb a={current ?? null} />
        <UploadButton accept={accept} onUploaded={(a) => onChange(a._id, a)} />
        <button type="button" className="btn btn-plain btn-sm" onClick={() => setOpen(true)}>
          Choose from library
        </button>
        {allowNone && value && (
          <button type="button" className="btn btn-plain btn-sm" onClick={() => onChange(null)}>
            Remove
          </button>
        )}
      </div>
      {open && (
        <Dialog title={`Choose ${kind === 'image' ? 'an image' : 'a video'}`} onClose={() => setOpen(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(110px,1fr))', gap: 10 }}>
            {assets.data?.items.map((a) => (
              <button
                key={a._id}
                type="button"
                className="btn btn-plain"
                style={{ height: 'auto', padding: 4, borderColor: a._id === value ? 'var(--red)' : undefined }}
                onClick={() => {
                  onChange(a._id, a);
                  setOpen(false);
                }}
              >
                <Thumb a={a} size={100} />
              </button>
            ))}
            {assets.data?.items.length === 0 && <p className="muted">Nothing uploaded yet.</p>}
          </div>
        </Dialog>
      )}
    </div>
  );
}
