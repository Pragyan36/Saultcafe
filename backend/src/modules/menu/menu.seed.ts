import { logger } from '../../config/logger.js';
import { slugify } from '../../utils/slug.js';
import { MenuCategory, MenuItem, ProductOption } from './menu.models.js';

/**
 * SAULT's menu exactly as it appears in original-ui/menu.html (canonical) and index.html.
 * Prices are copied, not invented. Option surcharges are not stated in the original UI, so they
 * are seeded at $0 for the owner to set. Runs only when the menu is empty, so owner edits are never overwritten.
 */
type Seed = { n: string; d?: string; p: number; tag?: string; opts?: 'sauce' | 'shake' | 'juice'; featured?: number; special?: boolean; diet?: 'vegetarian' };

const CATEGORIES: [string, Seed[]][] = [
  [
    "Sault's specials",
    [
      { n: 'Braised pork belly', d: 'Mashed potato and salad.', p: 2945, opts: 'sauce', special: true },
      { n: 'Grilled chicken', d: 'Salad and hot chips.', p: 2745, opts: 'sauce', special: true },
      { n: 'Chicken schnitzel', d: 'Chips and salad.', p: 2745, opts: 'sauce', special: true },
      { n: 'Chicken parmigiana', d: 'Eggplant, tomato sauce, mozzarella, parmesan.', p: 2745, opts: 'sauce', special: true },
      { n: 'Fish of the day', d: 'Battered, with salad, chips and tartare.', p: 2640, opts: 'sauce', special: true },
      { n: 'Fisherman bowl', d: 'Mixed seafood, chips and tartare.', p: 2540, opts: 'sauce', special: true },
      { n: 'Napoletana meatballs', d: 'Beef meatballs with flatbread.', p: 2335, opts: 'sauce', special: true },
    ],
  ],
  [
    'Pasta',
    [
      { n: 'Carbonara', d: 'Bacon, egg, cream, parmesan.', p: 2235, tag: 'Top seller', featured: 2 },
      { n: 'Boscaiola', d: 'Bacon, mushroom, cream, parmesan.', p: 2235, tag: 'Top seller', featured: 4 },
      { n: 'Creamy pesto', d: 'Chicken, mushroom, pesto and cream.', p: 2335 },
      { n: 'Salsa rosa', d: 'Chicken, mushroom, pink sauce.', p: 2235 },
      { n: 'Frutti di mare', d: 'Seafood, prawns, spinach, tomato and cream.', p: 2440 },
      { n: 'Veggie pasta', d: 'Mushroom, capsicum, tomato, pink sauce.', p: 2235, tag: 'Vegetarian', diet: 'vegetarian' },
    ],
  ],
  [
    'Burgers',
    [
      { n: 'Crazy burger', d: 'Beef, bacon, beetroot, tomato, cheese, aioli.', p: 2085 },
      { n: 'Chicken & bacon', d: 'Grilled chicken, bacon, caramelised onion, cheese, chipotle.', p: 1980 },
      { n: 'Tropical beef', d: 'Beef, caramelised onion, pineapple, cheese, aioli.', p: 1980 },
      { n: 'Classic beef', d: 'Beef, tomato relish, pickles, onion, aioli.', p: 1980 },
      { n: 'Chicken schnitzel burger', d: 'Beetroot, tomato, onion, cheese, chipotle.', p: 1880 },
      { n: 'Classic chicken', d: 'Fried chicken, lettuce, tomato, cheese, chipotle.', p: 1830 },
    ],
  ],
  [
    'All day',
    [
      { n: '12-hour braised lamb', d: 'Lamb shoulder, salad, tzatziki, flatbread, hot chips.', p: 2945 },
      { n: 'Baked eggs', d: 'Mushroom, tomato, chorizo, spinach, 3 eggs, avocado, sourdough.', p: 2540 },
      { n: 'Calamari', d: 'Lightly fried, with salad and lemon.', p: 2540, tag: 'Top seller', featured: 3 },
      { n: 'Chicken nuggets & chips', p: 1320 },
    ],
  ],
  [
    'Salads',
    [
      { n: 'Caesar salad', d: 'Cos, bacon, croutons, poached egg, parmesan.', p: 2030 },
      { n: 'Avocado salad', d: 'Lettuce, bacon, tomato, avocado, parmesan.', p: 2030 },
      { n: 'Chicken salad', d: 'Grilled chicken, onion, tomato, pickles, parmesan, balsamic.', p: 2030 },
      { n: 'Smoked salmon salad', d: 'Smoked salmon, onion, tomato, capers.', p: 2030 },
    ],
  ],
  [
    'Sides',
    [
      { n: 'House-made hash brown', d: 'Crisp, golden and made by hand in our kitchen.', p: 410, tag: 'Bestseller', featured: 1 },
      { n: 'Beer-battered chips', p: 1015 },
      { n: 'Sault salad', p: 1015 },
      { n: 'Sweet potato fries', p: 915 },
      { n: 'Flatbread', p: 815 },
      { n: 'Bacon', p: 660 },
      { n: 'Smoked salmon', p: 660 },
      { n: 'Mashed avocado', p: 510 },
      { n: 'Halloumi', p: 510 },
      { n: 'Mushrooms', p: 510 },
      { n: 'Sausage', p: 510 },
      { n: 'Spinach', p: 510 },
      { n: 'Beans', p: 510 },
      { n: 'Scrambled egg', p: 510 },
      { n: 'Roast tomatoes', p: 410 },
      { n: 'Poached egg', p: 305 },
      { n: 'Fried egg', p: 305 },
      { n: 'Hollandaise', p: 305 },
      { n: 'Relish', p: 305 },
    ],
  ],
  [
    'Drinks',
    [
      { n: 'Pineapple sunset smoothie', d: 'Pineapple and mango.', p: 1070 },
      { n: 'Summer berry smoothie', d: 'Mixed berries.', p: 1070 },
      { n: 'Snowberry smoothie', d: 'Strawberry and banana.', p: 1070 },
      { n: 'Milkshake', d: 'Choose your flavour.', p: 865, opts: 'shake' },
      { n: 'Fresh juice', d: 'Choose your juice.', p: 965, opts: 'juice' },
    ],
  ],
];

export async function seedMenu() {
  if (await MenuCategory.exists({})) {
    logger.info('seed: menu already exists, left unchanged');
    return { created: false };
  }
  const groups = {
    sauce: await ProductOption.create({
      name: 'Sauce',
      internalName: 'Specials sauce',
      minSelect: 0,
      maxSelect: 1,
      choices: ['Mushroom sauce', 'Diane sauce', 'Pepper sauce'].map((name) => ({ name, priceCents: 0 })),
    }),
    shake: await ProductOption.create({
      name: 'Flavour',
      internalName: 'Milkshake flavour',
      minSelect: 1,
      maxSelect: 1,
      choices: ['Chocolate', 'Vanilla', 'Caramel', 'Strawberry'].map((name) => ({ name, priceCents: 0 })),
    }),
    juice: await ProductOption.create({
      name: 'Juice',
      internalName: 'Fresh juice type',
      minSelect: 1,
      maxSelect: 1,
      choices: ['Orange', 'Apple', 'Carrot'].map((name) => ({ name, priceCents: 0 })),
    }),
  };

  let catOrder = 0;
  for (const [catName, items] of CATEGORIES) {
    catOrder += 10;
    const cat = await MenuCategory.create({ name: catName, slug: slugify(catName), sortOrder: catOrder });
    let order = 0;
    for (const s of items) {
      order += 10;
      await MenuItem.create({
        name: s.n,
        slug: slugify(s.n),
        description: s.d ?? '',
        category: cat._id,
        priceCents: s.p,
        badges: s.tag ? [s.tag] : [],
        dietary: s.diet ? [s.diet] : [],
        isFeatured: !!s.featured,
        featuredSort: s.featured ?? 0,
        isSpecial: !!s.special,
        sortOrder: order,
        optionGroups: s.opts ? [groups[s.opts]._id] : [],
      });
    }
  }
  logger.info('seed: menu created from original UI');
  return { created: true };
}
