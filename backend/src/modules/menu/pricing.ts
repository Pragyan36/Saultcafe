import { Types } from '../../db/index.js';
import { badRequest } from '../../utils/http.js';
import { MenuCategory, MenuItem, ProductOption } from './menu.models.js';

/** A cart line as sent by the browser: ids and quantities only, never prices. */
export interface LineInput {
  itemId: string;
  variationId?: string;
  choiceIds?: string[];
  qty: number;
  note?: string;
}

export interface PricedLine {
  menuItem: Types.ObjectId;
  name: string;
  unitPriceCents: number;
  variation?: { id: string; name: string; priceCents: number };
  options: { group: string; name: string; priceCents: number; choiceId: string }[];
  qty: number;
  lineTotalCents: number;
  note?: string;
}

const MAX_QTY = 50;

/**
 * Prices cart lines from the database. Throws 400 with a customer-friendly message if
 * anything is unavailable or invalid. This is the ONLY place item prices are calculated.
 */
export async function priceLines(lines: LineInput[]): Promise<PricedLine[]> {
  if (!lines.length) throw badRequest('Your order is empty.');
  if (lines.length > 60) throw badRequest('Too many different items in one order.');
  const ids = [...new Set(lines.map((l) => l.itemId))];
  const items = await MenuItem.find({ _id: { $in: ids }, deletedAt: null }).lean();
  const byId = new Map(items.map((i) => [String(i._id), i]));
  const catIds = [...new Set(items.map((i) => String(i.category)))];
  const activeCats = new Set(
    (await MenuCategory.find({ _id: { $in: catIds }, isActive: true, deletedAt: null }).select('_id').lean()).map((c) => String(c._id)),
  );
  const groupIds = [...new Set(items.flatMap((i) => i.optionGroups.map(String)))];
  const groups = new Map(
    (await ProductOption.find({ _id: { $in: groupIds }, deletedAt: null }).lean()).map((g) => [String(g._id), g]),
  );

  return lines.map((l) => {
    const item = byId.get(l.itemId);
    if (!item || !activeCats.has(String(item.category))) throw badRequest('An item in your order is no longer on the menu.');
    if (!item.isAvailable) throw badRequest(`${item.name} is sold out right now.`);
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > MAX_QTY) throw badRequest(`Quantity for ${item.name} must be 1–${MAX_QTY}.`);

    let base = item.priceCents;
    let variation: PricedLine['variation'];
    if (item.variations.length) {
      const v = l.variationId
        ? item.variations.find((x: any) => String(x._id) === l.variationId)
        : item.variations.find((x: any) => x.isDefault);
      if (!v) throw badRequest(`Choose a size for ${item.name}.`);
      if (!v.isAvailable) throw badRequest(`${item.name} (${v.name}) is sold out right now.`);
      base = v.priceCents;
      variation = { id: String(v._id), name: v.name, priceCents: v.priceCents };
    } else if (l.variationId) {
      throw badRequest(`${item.name} has no size options.`);
    }

    const chosen = new Set(l.choiceIds ?? []);
    const options: PricedLine['options'] = [];
    for (const gid of item.optionGroups.map(String)) {
      const g = groups.get(gid);
      if (!g) continue;
      const picked = g.choices.filter((c: any) => chosen.has(String(c._id)));
      picked.forEach((c: any) => chosen.delete(String(c._id)));
      if (picked.length < g.minSelect) throw badRequest(`Choose ${g.name.toLowerCase()} for ${item.name}.`);
      if (picked.length > g.maxSelect) throw badRequest(`Too many ${g.name.toLowerCase()} choices for ${item.name}.`);
      for (const c of picked) {
        if (!c.isAvailable) throw badRequest(`${c.name} is not available right now.`);
        options.push({ group: g.name, name: c.name, priceCents: c.priceCents, choiceId: String(c._id) });
      }
    }
    if (chosen.size) throw badRequest(`Some options chosen for ${item.name} aren't valid.`);

    const unit = base + options.reduce((s, o) => s + o.priceCents, 0);
    return {
      menuItem: item._id,
      name: item.name,
      unitPriceCents: unit,
      variation,
      options,
      qty: l.qty,
      lineTotalCents: unit * l.qty,
      note: l.note?.trim() || undefined,
    };
  });
}
