/**
 * SAULT's menu, copied from the café's printed menu ("Sault Restaurant-Cafe Menu", Nov 2026).
 * Names, descriptions and prices are as printed (prices in cents). Nothing here is invented:
 * where the printed menu lists choices ("eggs your way", "your choice of sauce") they become
 * option groups at $0; where it lists surcharges ("+$6.5") those are the choice prices.
 */

export type OptionSeed = {
  /** Stable admin label; also the key the import uses to find the group again. */
  internalName: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  choices: [name: string, priceCents: number][];
};

export type ItemSeed = {
  n: string;
  d?: string;
  p: number;
  tag?: string;
  /** internalName of each option group, in display order. */
  opts?: string[];
  /** Sizes; the first is the default. Replaces the base price. */
  sizes?: [name: string, priceCents: number][];
  featured?: number;
  special?: boolean;
  diet?: 'vegetarian';
};

export type CategorySeed = { name: string; d?: string; items: ItemSeed[] };

const SAUCE: [string, number][] = [
  ['Mushroom', 0],
  ['Diane', 0],
  ['Pepper', 0],
  ['Gravy', 0],
];
const EGGS: [string, number][] = [
  ['Poached', 0],
  ['Scrambled', 0],
  ['Fried', 0],
];

export const OPTION_GROUPS: OptionSeed[] = [
  { internalName: 'Eggs your way', name: 'Eggs', minSelect: 1, maxSelect: 1, choices: EGGS },
  {
    internalName: 'Breakfast sides & extras',
    name: 'Sides & extras',
    minSelect: 0,
    maxSelect: 16,
    choices: [
      ['Extra egg', 300],
      ['Relish', 300],
      ['Hollandaise', 300],
      ['House-made hash brown', 300],
      ['Avocado', 500],
      ['Halloumi', 500],
      ['Mushrooms', 500],
      ['Roast tomatoes', 500],
      ['Beans', 500],
      ['Sausage', 500],
      ['Spinach', 500],
      ['Scrambled eggs', 600],
      ['Bacon', 650],
      ['Smoked salmon', 650],
      ['Chorizo', 650],
    ],
  },
  { internalName: 'Chilli scrambled eggs add-ons', name: 'Add', minSelect: 0, maxSelect: 2, choices: [['Chorizo', 650], ['Croissant', 200]] },
  { internalName: 'Egg benedict protein', name: 'With', minSelect: 1, maxSelect: 1, choices: [['Bacon', 0], ['Smoked salmon', 0], ['Ham', 0]] },
  {
    internalName: 'Omelette filling',
    name: 'Your way',
    minSelect: 1,
    maxSelect: 1,
    choices: [['Bacon & cheese', 0], ['Smoked salmon', 0], ['Garden veggies & cheese', 0]],
  },
  {
    internalName: 'Toast bread',
    name: 'Bread',
    minSelect: 1,
    maxSelect: 1,
    choices: [['Raisin', 0], ['Sourdough', 0], ['Multigrain', 0], ['White', 0], ['Gluten free', 0]],
  },
  { internalName: 'Toast spread', name: 'With', minSelect: 1, maxSelect: 1, choices: [['Butter', 0], ['Honey', 0], ['Vegemite', 0], ['Jam', 0]] },
  { internalName: 'Sauce of your choice', name: 'Sauce', minSelect: 1, maxSelect: 1, choices: SAUCE },
  { internalName: 'Burger deal', name: 'Make it a deal', minSelect: 0, maxSelect: 1, choices: [['+ Chips', 300], ['+ Chips & can Coke', 600]] },
  { internalName: 'Pasta type', name: 'Pasta', minSelect: 1, maxSelect: 1, choices: [['Penne', 0], ['Spaghetti', 0], ['Fettuccine', 0]] },
  {
    internalName: 'Salad extras',
    name: 'Extra',
    minSelect: 0,
    maxSelect: 4,
    choices: [['Chicken', 550], ['Halloumi cheese', 550], ['Avocado', 550], ['Egg', 300]],
  },
  { internalName: 'Waffle or pancake base', name: 'Pick your base', minSelect: 1, maxSelect: 1, choices: [['Waffle', 0], ['Pancake', 0]] },
  {
    internalName: 'Build your own: sweet',
    name: 'Go sweet',
    minSelect: 0,
    maxSelect: 7,
    choices: [
      ['Banana', 300],
      ['Strawberry', 300],
      ['Kiwifruit', 300],
      ['Maple syrup sauce', 150],
      ['Caramel sauce', 150],
      ['Strawberry sauce', 150],
      ['Chocolate sauce', 150],
    ],
  },
  {
    internalName: 'Build your own: savoury',
    name: '…or go savoury',
    minSelect: 0,
    maxSelect: 17,
    choices: [
      ['Poached egg', 300],
      ['Fried egg', 300],
      ['Boiled egg', 300],
      ['Scrambled eggs', 600],
      ['Bacon', 650],
      ['Chorizo', 650],
      ['Smoked salmon', 650],
      ['Smashed avocado', 500],
      ['Halloumi cheese', 500],
      ['Mushrooms', 500],
      ['Roast tomatoes', 500],
      ['Beans', 500],
      ['Sausage', 500],
      ['Spinach', 500],
      ['Hash brown', 300],
      ['Relish', 300],
      ['Hollandaise', 300],
    ],
  },
  {
    internalName: 'Build your own: finish',
    name: 'Finish it off',
    minSelect: 0,
    maxSelect: 7,
    choices: [
      ['Vanilla ice cream (scoop)', 400],
      ['Chocolate ice cream (scoop)', 400],
      ['Caramel ice cream (scoop)', 400],
      ['Rainbow ice cream (scoop)', 400],
      ['Boysenberry ice cream (scoop)', 400],
      ['Cookies ice cream (scoop)', 400],
      ['Whipped cream', 150],
    ],
  },
  { internalName: 'Coffee milk', name: 'Milk', minSelect: 0, maxSelect: 1, choices: [['Soy', 80], ['Almond', 80], ['Oat', 80], ['Lactose free', 80]] },
  {
    internalName: 'Coffee extras',
    name: 'Extras',
    minSelect: 0,
    maxSelect: 5,
    choices: [['Decaf', 80], ['Extra shot', 80], ['Hazelnut', 80], ['Caramel', 80], ['Vanilla', 80]],
  },
  {
    internalName: 'Tea type',
    name: 'Tea',
    minSelect: 1,
    maxSelect: 1,
    choices: [['English breakfast', 0], ['Earl grey', 0], ['Green tea', 0], ['Lemongrass & ginger', 0], ['Peppermint', 0], ['Chai', 0]],
  },
  { internalName: 'Tea milk', name: 'Milk', minSelect: 0, maxSelect: 1, choices: [['Add milk', 50]] },
  { internalName: 'Fresh juice type', name: 'Juice', minSelect: 1, maxSelect: 1, choices: [['Carrot', 0], ['Orange', 0], ['Apple', 0]] },
  { internalName: 'Soft drink flavour', name: 'Drink', minSelect: 1, maxSelect: 1, choices: [['Coke', 0], ['Coke no sugar', 0], ['Sprite', 0], ['Fanta', 0]] },
  { internalName: 'Side sauce', name: 'Sauce', minSelect: 1, maxSelect: 1, choices: SAUCE },
];

const COFFEE = ['Coffee milk', 'Coffee extras'];
const SM = (s: number, m: number): [string, number][] => [
  ['Small', s],
  ['Medium', m],
];

export const MENU: CategorySeed[] = [
  {
    name: 'All day breakfast',
    d: 'Please let us know about any special dietary requirements. Vegan or gluten free may be available on request.',
    items: [
      { n: 'Chilli scrambled eggs', d: 'Chilli scrambled eggs & crispy fried shallots on sourdough.', p: 1800, opts: ['Chilli scrambled eggs add-ons', 'Breakfast sides & extras'] },
      { n: 'Brekkie burger', d: 'Egg, bacon, grilled halloumi, spinach & tomato relish in a bun.', p: 1700, opts: ['Breakfast sides & extras'] },
      { n: 'Eggs on toast', d: 'Eggs your way (poached, scrambled or fried) on toast.', p: 1400, opts: ['Eggs your way', 'Breakfast sides & extras'] },
      { n: 'Egg benedict', d: 'Poached eggs on toasted brioche with bacon, smoked salmon or ham, finished with hollandaise.', p: 2300, opts: ['Egg benedict protein', 'Breakfast sides & extras'] },
      { n: 'Smashed avocado', d: 'Smashed avo on grain toast with poached eggs, Mexican salsa, beetroot relish, fetta & balsamic glaze.', p: 2400, opts: ['Breakfast sides & extras'] },
      { n: 'Granola', d: 'Homemade crunchy granola & mixed nuts with creamy vanilla yogurt, seasonal fruit & berry compote.', p: 1900 },
      { n: 'Baked eggs', d: 'Eggs baked with spicy pork chorizo, mushrooms, cherry tomato, red onion & spinach, with avocado & sourdough.', p: 2300, opts: ['Breakfast sides & extras'] },
      { n: 'Omelette', d: 'A fluffy omelette, your way: bacon & cheese, smoked salmon, or garden veggies & cheese, with toast.', p: 2300, opts: ['Omelette filling', 'Breakfast sides & extras'] },
      { n: 'Middle Eastern platter', d: 'Two eggs your way with smoky baba ghanoush, hung yogurt, olives, salsa, baked beans & warm flatbread.', p: 2500, opts: ['Eggs your way', 'Breakfast sides & extras'] },
      { n: 'Verdure', d: 'Two eggs your way, sautéed mushrooms, roast tomatoes, baked beans & a homemade hash brown on toasted sourdough.', p: 2500, opts: ['Eggs your way', 'Breakfast sides & extras'] },
      { n: 'Americana', d: 'Two eggs your way, crispy bacon, a pork sausage, sautéed mushrooms & a homemade hash brown on toasted sourdough.', p: 2600, opts: ['Eggs your way', 'Breakfast sides & extras'] },
      { n: 'Halloumi lover', d: 'Two eggs your way, grilled halloumi, sautéed mushrooms, smashed avocado & a homemade hash brown on toasted sourdough.', p: 2600, opts: ['Eggs your way', 'Breakfast sides & extras'] },
      { n: 'Toast', d: 'Raisin, sourdough, multigrain, white or GF bread with butter, honey, Vegemite or jam.', p: 800, opts: ['Toast bread', 'Toast spread'] },
      { n: 'Egg & bacon roll', d: 'With cheese, rocket & relish on a brioche bun.', p: 1500, opts: ['Breakfast sides & extras'] },
    ],
  },
  {
    name: 'Lunch favourites',
    items: [
      { n: 'Toasted chicken wrap', d: 'Chicken, chipotle sauce, mixed lettuce, tomato & red onion, with chips.', p: 2100 },
      { n: 'Nachos', d: 'Corn chips loaded with chicken, melted cheese, salsa, guacamole, sour cream & jalapeños.', p: 2100 },
      { n: 'Calamari', d: 'Tender calamari marinated in our own spice mix, with chips, salad & aioli.', p: 2300, tag: 'Top seller', featured: 3 },
      { n: 'Fish of the day', d: 'Beer-battered fish with chips, salad & tartare sauce.', p: 2400, special: true },
      { n: 'Seafood skewers', d: 'Grilled seafood skewers with chips, salad & tartare sauce.', p: 3000 },
      { n: 'Fisherman bowl', d: 'A bowl of mixed seafood with chips & tartare sauce.', p: 2400, special: true },
      { n: 'Napoletana meatballs', d: 'Beef meatballs in napoletana sauce with Sault flatbread.', p: 2400, special: true },
      { n: 'Braised pork belly', d: 'Braised pork belly with creamy mashed potato & fresh salad.', p: 2800, special: true },
    ],
  },
  {
    name: 'From the grill',
    d: 'Sauce of your choice: mushroom, Diane, pepper or gravy.',
    items: [
      { n: '12hr braised lamb', d: 'Tender lamb shoulder braised for 12 hours, with tzatziki, flatbread, salad & chips.', p: 2800 },
      { n: 'Tassie steak', d: 'A classic Tassie steak with salad, hot chips & your choice of sauce.', p: 3000, opts: ['Sauce of your choice'] },
      { n: 'Sizzling steak', d: 'Sizzling on a hot plate, topped with an egg, with salad, chips & your choice of sauce.', p: 3200, opts: ['Sauce of your choice'] },
      { n: 'Grilled chicken', d: 'Grilled chicken with salad, chips & your choice of sauce.', p: 2600, opts: ['Sauce of your choice'], special: true },
      { n: 'Chicken schnitzel', d: 'Golden crumbed chicken schnitzel with chips, salad & your choice of sauce.', p: 2600, opts: ['Sauce of your choice'], special: true },
      { n: 'Chicken parmigiana', d: 'Crumbed chicken, napoletana sauce, melted mozzarella & parmesan, with chips & salad.', p: 2600, special: true },
    ],
  },
  {
    name: "Sault's burgers",
    d: 'Make it a deal: add chips for $3, or chips & a can of Coke for $6.',
    items: [
      { n: 'Classic chicken burger', d: 'Crispy fried chicken, lettuce, tomato, cheese & chipotle sauce.', p: 1850, opts: ['Burger deal'] },
      { n: 'Chicken schnitzel burger', d: 'Crumbed chicken schnitzel, lettuce, tomato, beetroot, red onion, cheese & chipotle sauce.', p: 1900, opts: ['Burger deal'] },
      { n: 'Chicken & bacon burger', d: 'Grilled chicken & bacon with caramelised onion, lettuce, tomato, cheese & chipotle sauce.', p: 1950, opts: ['Burger deal'] },
      { n: 'Classic beef burger', d: 'Beef patty, tomato relish, pickles, onion, tomato, lettuce, cheese & aioli.', p: 1950, opts: ['Burger deal'] },
      { n: 'Tropical beef burger', d: 'Beef patty with pineapple, caramelised onion, lettuce, tomato, cheese & aioli.', p: 1950, opts: ['Burger deal'] },
      { n: 'Crazy burger', d: 'Beef patty & bacon stacked with beetroot, red onion, lettuce, tomato, cheese & aioli.', p: 2100, opts: ['Burger deal'] },
    ],
  },
  {
    name: "Sault's pasta",
    d: 'Choice of penne, spaghetti or fettuccine. All served with parmesan cheese.',
    items: [
      { n: 'Carbonara', d: 'Creamy sauce with bacon, egg, spring onion & garlic.', p: 2300, opts: ['Pasta type'], tag: 'Top seller', featured: 2 },
      { n: 'Boscaiola', d: 'Creamy sauce with bacon, mushroom, onion, spring onion & garlic.', p: 2300, opts: ['Pasta type'], tag: 'Top seller', featured: 4 },
      { n: 'Creamy pesto', d: 'Chicken & mushroom in a creamy pesto sauce with onion, spring onion & garlic.', p: 2400, opts: ['Pasta type'] },
      { n: 'Salsa rosa', d: 'Chicken & mushroom in a pink tomato-cream sauce with onion, spring onion & garlic.', p: 2300, opts: ['Pasta type'] },
      { n: 'Frutti di mare', d: 'Prawns & mixed seafood with spinach, cherry tomatoes, spring onion, garlic & cream.', p: 2600, opts: ['Pasta type'] },
      { n: 'Veggies', d: 'Mushroom, cherry tomatoes, capsicum, onion, spring onion & garlic in a pink sauce.', p: 2300, opts: ['Pasta type'], tag: 'Vegetarian', diet: 'vegetarian' },
    ],
  },
  {
    name: "Sault's salads",
    d: 'Vegan, dairy free & gluten free options are available on request.',
    items: [
      { n: 'Caesar salad', d: 'Crisp baby cos, bacon, crunchy croutons, poached eggs & parmesan tossed in Caesar dressing.', p: 2250, opts: ['Salad extras'] },
      { n: 'Halloumi salad', d: 'Mixed leaves & grilled halloumi with capsicum, cucumber, onion & egg.', p: 2000, opts: ['Salad extras'] },
      { n: 'Salmon salad', d: 'Mixed leaves & smoked salmon with onion, cherry tomatoes & capers.', p: 2250, opts: ['Salad extras'] },
      { n: 'Avocado salad', d: 'Mixed leaves, crispy bacon, cherry tomatoes, fresh avocado & parmesan.', p: 2000, opts: ['Salad extras'] },
      { n: 'Chicken salad', d: 'Mixed leaves & grilled chicken with onion, cherry tomatoes, pickled cucumber, parmesan & balsamic glaze.', p: 2250, opts: ['Salad extras'] },
    ],
  },
  {
    name: 'Kids menu',
    items: [
      { n: 'Cheese toastie', p: 800 },
      { n: 'Ham & cheese toastie', p: 1200 },
      { n: 'Ham & cheese croissant', p: 1350 },
      { n: 'Kid combo', d: 'Egg, hash brown & sausage.', p: 1200 },
      { n: 'Chicken nuggets & chips', p: 1200 },
      { n: 'Chicken popcorn & chips', p: 1200 },
      { n: 'Mini pancakes', d: 'Strawberry, ice cream, whipped cream & maple syrup.', p: 1400 },
    ],
  },
  {
    name: 'Sweets & waffles',
    d: 'Freshly baked cakes & cookies in our cabinet. Gluten-free option on request.',
    items: [
      { n: 'Sault pancake', d: 'Maple syrup, berry compote, ice cream & whipped cream.', p: 2100, tag: 'House favourite' },
      { n: 'Valentine waffles', d: 'Fresh strawberries, kiwis, boysenberry ice cream & whipped cream.', p: 1800 },
      { n: 'Snowman brownie', d: 'Warm brownie, vanilla ice cream & seasonal fruit with chocolate syrup.', p: 1500 },
      { n: 'Oreo waffle', d: 'Cookies & cream ice cream, waffles & seasonal fruit with chocolate syrup.', p: 1500 },
      {
        n: 'Build your own waffle or pancake',
        d: 'Pick your base, then go sweet or savoury and finish it off.',
        p: 700,
        opts: ['Waffle or pancake base', 'Build your own: sweet', 'Build your own: savoury', 'Build your own: finish'],
      },
      { n: 'The brekkie stack', d: '2 x pancakes, crispy bacon, eggs your way & maple syrup.', p: 2500, opts: ['Eggs your way'] },
    ],
  },
  {
    name: 'Sides & extras',
    d: 'Add to any dish.',
    items: [
      { n: 'House-made hash brown', d: 'Crisp, golden and made by hand in our kitchen.', p: 300, tag: 'Bestseller', featured: 1 },
      { n: 'Extra egg', p: 300 },
      { n: 'Relish', p: 300 },
      { n: 'Hollandaise', p: 300 },
      { n: 'Avocado', p: 500 },
      { n: 'Halloumi', p: 500 },
      { n: 'Mushrooms', p: 500 },
      { n: 'Roast tomatoes', p: 500 },
      { n: 'Beans', p: 500 },
      { n: 'Sausage', p: 500 },
      { n: 'Spinach', p: 500 },
      { n: 'Sauce', d: 'Pepper, mushroom, Diane or gravy.', p: 500, opts: ['Side sauce'] },
      { n: 'Scrambled eggs', p: 600 },
      { n: 'Bacon', p: 650 },
      { n: 'Smoked salmon', p: 650 },
      { n: 'Chorizo', p: 650 },
      { n: 'Beer-battered chips', p: 800 },
      { n: 'Flatbread', p: 800 },
      { n: 'Sweet potato fries', p: 900 },
    ],
  },
  {
    name: 'Coffee & tea',
    d: 'Soy, almond, oat or lactose free milk, decaf, an extra shot or hazelnut, caramel or vanilla syrup: +$0.80 each.',
    items: [
      { n: 'Short black', p: 400, opts: COFFEE },
      { n: 'Piccolo', p: 450, opts: COFFEE },
      { n: 'Long black', p: 450, sizes: SM(450, 550), opts: COFFEE },
      { n: 'Cappuccino', p: 450, sizes: SM(450, 550), opts: COFFEE },
      { n: 'Latte', p: 450, sizes: SM(450, 550), opts: COFFEE },
      { n: 'Flat white', p: 450, sizes: SM(450, 550), opts: COFFEE },
      { n: 'Hot chocolate', p: 450, sizes: SM(450, 550), opts: COFFEE },
      { n: 'Chai latte', p: 450, sizes: SM(450, 550), opts: COFFEE },
      { n: 'Mocha', p: 500, sizes: SM(500, 600), opts: COFFEE },
      { n: 'Tea', d: 'English breakfast, Earl grey, green tea, lemongrass & ginger, peppermint or chai.', p: 500, opts: ['Tea type', 'Tea milk'] },
    ],
  },
  {
    name: 'Cold drinks & smoothies',
    items: [
      { n: 'Iced chocolate', d: 'With ice cream and whipped cream.', p: 850 },
      { n: 'Iced coffee', d: 'With ice cream and whipped cream.', p: 850 },
      { n: 'Iced mocha', d: 'With ice cream and whipped cream.', p: 850 },
      { n: 'Berry Good Morning smoothie', d: 'Mixed berries.', p: 1000 },
      { n: 'Moonah Sunset smoothie', d: 'Pineapple + mango.', p: 1000 },
      { n: 'Berry Nana smoothie', d: 'Strawberry + banana.', p: 1000 },
      { n: 'Mango Tango smoothie', d: 'Mango + strawberry.', p: 1000 },
      { n: 'Freshly squeezed juice', d: 'Carrot, orange or apple.', p: 750, opts: ['Fresh juice type'] },
      { n: 'Soft drink', d: 'Coke, Coke no sugar, Sprite or Fanta.', p: 350, opts: ['Soft drink flavour'] },
      { n: 'Still water', p: 400 },
      { n: 'Sparkling water', p: 500 },
      { n: 'Ginger beer', p: 500 },
      { n: 'Lemon lime bitters', p: 500 },
    ],
  },
  {
    name: 'Shakes',
    items: [
      { n: 'Velvet Vanilla shake', p: 800 },
      { n: 'Strawberry Swirl shake', p: 800 },
      { n: 'Cookie Jar Raid shake', d: 'Cookies & cream.', p: 800 },
      { n: 'Snickers Smash shake', p: 900 },
      { n: 'Triple Choc Craving shake', p: 800 },
      { n: 'Golden Caramel Dream shake', p: 800 },
      { n: 'Brownie Jawbreaker monster shake', d: 'Chocolate ice cream, wafer rolls, brownie, orange balls, whipped cream, red Oreos & chocolate sauce.', p: 1500, tag: 'Monster shake' },
      { n: 'Strawberry Sucker-Punch monster shake', d: 'Boysenberry ice cream, strawberry Oreos, wafer cone, whipped cream & strawberry sauce.', p: 1500, tag: 'Monster shake' },
      { n: 'Nutella & Oreo monster shake', d: 'Vanilla ice cream, Nutella, Oreos, whipped cream & chocolate sauce.', p: 1500, tag: 'Monster shake' },
      { n: 'Killer Vanilla monster shake', d: 'Vanilla ice cream, waffle, wafer rolls, whipped cream & chocolate sauce.', p: 1500, tag: 'Monster shake' },
      { n: 'Cotton Candy monster shake', d: 'Rainbow ice cream, marshmallow, sprinkle cookies, whipped cream & strawberry sauce.', p: 1500, tag: 'Monster shake' },
      { n: 'Salted Caramel monster shake', d: 'Caramel ice cream, Snickers bar, waffle, whipped cream & caramel sauce.', p: 1500, tag: 'Monster shake' },
    ],
  },
];
