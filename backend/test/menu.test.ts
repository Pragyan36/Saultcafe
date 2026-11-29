import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/modules/audit/audit.js';
import { MenuCategory, MenuItem, ProductOption } from '../src/modules/menu/menu.models.js';
import { seedMenu } from '../src/modules/menu/menu.seed.js';
import { priceLines } from '../src/modules/menu/pricing.js';
import { loggedIn } from './helpers.js';

describe('menu seed (from original UI)', () => {
  it('creates the original categories and prices, once', async () => {
    await seedMenu();
    const cats = await MenuCategory.find().sort({ sortOrder: 1 });
    expect(cats.map((c) => c.name)).toEqual(["Sault's specials", 'Pasta', 'Burgers', 'All day', 'Salads', 'Sides', 'Drinks']);
    const hash = await MenuItem.findOne({ slug: 'house-made-hash-brown' });
    expect(hash?.priceCents).toBe(410);
    expect(hash?.isFeatured).toBe(true);
    expect(await MenuItem.countDocuments({ isFeatured: true })).toBe(4);
    expect(await MenuItem.countDocuments({ isSpecial: true })).toBe(7);
    expect(await MenuItem.countDocuments()).toBe(51);
    const again = await seedMenu();
    expect(again.created).toBe(false);
    expect(await MenuItem.countDocuments()).toBe(51);
  });
});

describe('public menu', () => {
  it('returns active categories with items and option groups; hides inactive categories', async () => {
    await seedMenu();
    await MenuCategory.updateOne({ slug: 'salads' }, { isActive: false });
    const r = await request(createApp()).get('/api/public/menu');
    expect(r.status).toBe(200);
    expect(r.body.categories.map((c: { slug: string }) => c.slug)).not.toContain('salads');
    const drinks = r.body.categories.find((c: { slug: string }) => c.slug === 'drinks');
    const shake = drinks.items.find((i: { slug: string }) => i.slug === 'milkshake');
    expect(shake.optionGroups[0].choices.map((c: { name: string }) => c.name)).toEqual(['Chocolate', 'Vanilla', 'Caramel', 'Strawberry']);
    expect(JSON.stringify(r.body)).not.toContain('deletedAt');

    const one = await request(createApp()).get('/api/public/menu/items/carbonara');
    expect(one.body.priceCents).toBe(2235);
    expect(one.body.categoryName).toBe('Pasta');
    expect((await request(createApp()).get('/api/public/menu/items/caesar-salad')).status).toBe(404);
    expect((await request(createApp()).get('/api/public/menu/items/$where')).status).toBe(400);
  });
});

describe('server-side pricing', () => {
  it('uses DB prices, variations and option surcharges; ignores nothing from the client', async () => {
    await seedMenu();
    const sauce = await ProductOption.findOne({ name: 'Sauce' });
    sauce!.choices[0]!.priceCents = 350; // owner sets mushroom sauce to $3.50
    await sauce!.save();
    const pork = await MenuItem.findOne({ slug: 'braised-pork-belly' });
    const [line] = await priceLines([{ itemId: String(pork!._id), qty: 2, choiceIds: [String(sauce!.choices[0]!._id)] }]);
    expect(line!.unitPriceCents).toBe(2945 + 350);
    expect(line!.lineTotalCents).toBe((2945 + 350) * 2);

    pork!.variations.push({ name: 'Large', priceCents: 3400, isDefault: true, isAvailable: true } as never);
    await pork!.save();
    const [big] = await priceLines([{ itemId: String(pork!._id), qty: 1 }]);
    expect(big!.unitPriceCents).toBe(3400);
  });

  it('rejects sold-out items, missing required options, too many options and foreign option ids', async () => {
    await seedMenu();
    const shake = await MenuItem.findOne({ slug: 'milkshake' });
    const flavour = await ProductOption.findOne({ name: 'Flavour' });
    const sauce = await ProductOption.findOne({ name: 'Sauce' });
    await expect(priceLines([{ itemId: String(shake!._id), qty: 1 }])).rejects.toThrow(/Choose flavour/);
    await expect(
      priceLines([{ itemId: String(shake!._id), qty: 1, choiceIds: flavour!.choices.slice(0, 2).map((c: any) => String(c._id)) }]),
    ).rejects.toThrow(/Too many/);
    await expect(
      priceLines([{ itemId: String(shake!._id), qty: 1, choiceIds: [String(flavour!.choices[0]!._id), String(sauce!.choices[0]!._id)] }]),
    ).rejects.toThrow(/aren't valid/);
    await expect(priceLines([{ itemId: String(shake!._id), qty: 0, choiceIds: [String(flavour!.choices[0]!._id)] }])).rejects.toThrow(/Quantity/);
    shake!.isAvailable = false;
    await shake!.save();
    await expect(priceLines([{ itemId: String(shake!._id), qty: 1, choiceIds: [String(flavour!.choices[0]!._id)] }])).rejects.toThrow(/sold out/);
  });
});

describe('admin menu management', () => {
  it('owner creates a category and item; price change and availability are audited', async () => {
    const o = await loggedIn('Owner');
    const cat = await o.post('/api/admin/menu/categories', { name: 'Coffee' });
    expect(cat.status).toBe(201);
    expect(cat.body.slug).toBe('coffee');
    const item = await o.post('/api/admin/menu/items', {
      name: 'Flat white',
      category: cat.body._id,
      priceCents: 500,
      variations: [
        { name: 'Regular', priceCents: 500, isDefault: true },
        { name: 'Large', priceCents: 600 },
      ],
    });
    expect(item.status).toBe(201);
    const bad = await o.post('/api/admin/menu/items', { name: 'X', category: cat.body._id, priceCents: 4.5 });
    expect(bad.status).toBe(400);
    const noDefault = await o.post('/api/admin/menu/items', {
      name: 'Y', category: cat.body._id, priceCents: 400, variations: [{ name: 'A', priceCents: 400 }],
    });
    expect(noDefault.status).toBe(400);

    expect((await o.patch(`/api/admin/menu/items/${item.body._id}`, { priceCents: 550 })).status).toBe(200);
    expect((await o.patch(`/api/admin/menu/items/${item.body._id}`, { isAvailable: false })).status).toBe(200);
    expect(await AuditLog.countDocuments({ action: 'item.price_change' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'item.availability' })).toBe(1);
    // a partial update must not reset other fields to defaults
    const kept = await MenuItem.findById(item.body._id);
    expect(kept!.variations).toHaveLength(2);
    expect(kept!.priceCents).toBe(550);

    // category with items can't be deleted; item soft-deletes
    expect((await o.del(`/api/admin/menu/categories/${cat.body._id}`)).status).toBe(400);
    expect((await o.del(`/api/admin/menu/items/${item.body._id}`)).status).toBe(204);
    expect(await MenuItem.countDocuments({ deletedAt: null })).toBe(0);
    expect((await o.del(`/api/admin/menu/categories/${cat.body._id}`)).status).toBe(204);
  });

  it('option groups validate min/max and cannot be deleted while used', async () => {
    const o = await loggedIn('Owner');
    const bad = await o.post('/api/admin/menu/option-groups', { name: 'Milk', minSelect: 2, maxSelect: 1, choices: [{ name: 'Oat' }] });
    expect(bad.status).toBe(400);
    const g = await o.post('/api/admin/menu/option-groups', { name: 'Milk', maxSelect: 1, choices: [{ name: 'Oat', priceCents: 80 }, { name: 'Soy', priceCents: 80 }] });
    expect(g.status).toBe(201);
    const cat = await o.post('/api/admin/menu/categories', { name: 'Coffee' });
    await o.post('/api/admin/menu/items', { name: 'Latte', category: cat.body._id, priceCents: 500, optionGroups: [g.body._id] });
    expect((await o.del(`/api/admin/menu/option-groups/${g.body._id}`)).status).toBe(400);
  });

  it('kitchen can read but not edit the menu', async () => {
    await seedMenu();
    const k = await loggedIn('Kitchen');
    expect((await k.get('/api/admin/menu/items')).status).toBe(200);
    const item = await MenuItem.findOne();
    expect((await k.patch(`/api/admin/menu/items/${item!._id}`, { priceCents: 1 })).status).toBe(403);
  });
});
