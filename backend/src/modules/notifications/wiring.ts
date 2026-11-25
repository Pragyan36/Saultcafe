import { setOrderEmitter } from '../orders/orders.js';
import { setReservationEmitter } from '../reservations/reservations.js';
import { emitTo, notify } from './notifications.js';

/** Connects order and reservation events to staff notifications and live screens. */
const money = (c: number) => `$${(c / 100).toFixed(2)}`;

setOrderEmitter((o, event) => {
  const payload = { id: String(o._id), number: o.number, status: o.status, paymentStatus: o.paymentStatus };
  emitTo('perm:orders.read', 'order:update', payload);
  emitTo(`order:${o.publicId}`, 'order:status', { status: o.status, paymentStatus: o.paymentStatus });
  if (event === 'created') {
    void notify({
      type: 'order.new',
      title: `New order ${o.number} · ${money(o.totalCents)}`,
      body: `${o.contact!.name} · ${o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} ${o.scheduledLabel}`,
      link: '/admin/orders',
      audience: 'orders.read',
    });
  }
});

setReservationEmitter((r: any) => {
  emitTo('perm:reservations.read', 'reservation:update', { id: String(r._id), code: r.code, status: r.status });
  if (r.status === 'PENDING' && r.history?.length === 1) {
    void notify({
      type: 'reservation.new',
      title: `Booking request ${r.code}`,
      body: `${r.contact.name} · ${r.partySize} guests · ${r.date}`,
      link: '/admin/reservations',
      audience: 'reservations.read',
    });
  }
});
