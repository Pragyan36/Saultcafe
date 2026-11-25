import { useSyncExternalStore } from 'react';

/** Cart keeps ids and quantities only. Prices always come from the menu API / server quote. */
export interface CartLine {
  key: string;
  itemId: string;
  variationId?: string;
  choiceIds: string[];
  qty: number;
}

const KEY = 'sault-cart-v2';
let lines: CartLine[] = load();
const subs = new Set<() => void>();

function load(): CartLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((l) => l && typeof l.itemId === 'string' && Number.isInteger(l.qty) && l.qty > 0) : [];
  } catch {
    return [];
  }
}
function commit(next: CartLine[]) {
  lines = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    /* private mode */
  }
  subs.forEach((f) => f());
}

export const lineKey = (itemId: string, variationId: string | undefined, choiceIds: string[]) =>
  [itemId, variationId ?? '', [...choiceIds].sort().join(',')].join('|');

export const cart = {
  get: () => lines,
  subscribe: (f: () => void) => {
    subs.add(f);
    return () => subs.delete(f);
  },
  add(itemId: string, variationId: string | undefined, choiceIds: string[], qty = 1) {
    const key = lineKey(itemId, variationId, choiceIds);
    const hit = lines.find((l) => l.key === key);
    commit(hit ? lines.map((l) => (l === hit ? { ...l, qty: Math.min(50, l.qty + qty) } : l)) : [...lines, { key, itemId, variationId, choiceIds, qty }]);
  },
  change(key: string, d: number) {
    commit(lines.map((l) => (l.key === key ? { ...l, qty: Math.min(50, l.qty + d) } : l)).filter((l) => l.qty > 0));
  },
  remove(key: string) {
    commit(lines.filter((l) => l.key !== key));
  },
  clear() {
    commit([]);
  },
};

export const useCart = () => useSyncExternalStore(cart.subscribe, cart.get, cart.get);
