/** Orders placed from this browser, so customers can find and track them again (no account needed). */
export interface SavedOrder {
  publicId: string;
  token: string;
  number: string;
  totalCents: number;
  createdAt: string;
}
const KEY = 'sault-orders';

export function savedOrders(): SavedOrder[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((o) => o && typeof o.publicId === 'string' && typeof o.token === 'string') : [];
  } catch {
    return [];
  }
}
export function saveOrder(o: SavedOrder) {
  try {
    localStorage.setItem(KEY, JSON.stringify([o, ...savedOrders().filter((x) => x.publicId !== o.publicId)].slice(0, 30)));
  } catch {
    /* private mode */
  }
}
export function forgetOrders() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
