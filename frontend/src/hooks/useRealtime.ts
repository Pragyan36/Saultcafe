import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';

/** One shared connection. The server reads the HttpOnly session cookie, so no token is handled here. */
let socket: Socket | null = null;
export function getSocket() {
  // The static host can't carry websockets, so there the socket goes straight to the API server.
  const opts = { path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] };
  const origin = import.meta.env.VITE_API_ORIGIN;
  socket ??= origin ? io(origin, opts) : io(opts);
  return socket;
}

/** A short two-tone chime for new orders/bookings (no audio file needed). */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.32);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    /* audio blocked until the user interacts with the page */
  }
}

/** Staff screens: refresh the right data the moment something changes. */
export function useStaffRealtime(enabled: boolean, onNotification?: (n: { title: string; type: string; link: string }) => void) {
  const qc = useQueryClient();
  const cb = useRef(onNotification);
  cb.current = onNotification;
  useEffect(() => {
    if (!enabled) return;
    const s = getSocket();
    // Reconnect so the server re-reads the (possibly new) session cookie.
    s.disconnect().connect();
    const onNote = (n: { title: string; type: string; link: string }) => {
      qc.invalidateQueries({ queryKey: ['admin', 'notifications'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      if (n.type === 'order.new' || n.type === 'reservation.new') chime();
      cb.current?.(n);
    };
    const onOrder = () => {
      qc.invalidateQueries({ queryKey: ['admin', 'orders'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    };
    const onRes = () => {
      qc.invalidateQueries({ queryKey: ['admin', 'reservations'] });
      qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    };
    s.on('notification', onNote);
    s.on('order:update', onOrder);
    s.on('reservation:update', onRes);
    return () => {
      s.off('notification', onNote);
      s.off('order:update', onOrder);
      s.off('reservation:update', onRes);
    };
  }, [enabled, qc]);
}

/** Customer tracking page: live status for one order. */
export function useOrderLive(publicId: string, token: string, onChange: () => void) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    if (!publicId || !token) return;
    const s = getSocket();
    const join = () => s.emit('track', { publicId, token });
    if (s.connected) join();
    s.on('connect', join);
    const on = () => cb.current();
    s.on('order:status', on);
    return () => {
      s.off('connect', join);
      s.off('order:status', on);
    };
  }, [publicId, token]);
}
