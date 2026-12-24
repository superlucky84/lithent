import type { Category, Product } from '../src/data/types.ts';

const shelf = (
  category: Category,
  items: [name: string, note: string, price: number][]
): Product[] =>
  items.map(([name, note, price]) => ({
    id: name.toLowerCase().replaceAll(' ', '-'),
    category,
    name,
    note,
    price,
  }));

export const products: Product[] = [
  ...shelf('tea', [
    ['Boseong Sejak', 'Second-pick green tea, soft and nutty', 1800],
    ['Hadong Ujeon', 'First spring leaves, sweet and light', 3200],
    ['Jeju Roasted Green', 'Pan-roasted, a little smoky', 1500],
    ['Gyokuro Asahi', 'Shaded for three weeks, deep umami', 3600],
    ['Sencha Yabukita', 'Everyday steamed green tea', 1400],
    ['Genmaicha', 'Green tea with toasted rice', 1200],
    ['Hojicha Dark', 'Roasted stems, low caffeine', 1300],
    ['Matcha Kumo', 'Stone-ground, for whisking', 2900],
    ['Dragon Well', 'Flat leaves, chestnut finish', 2600],
    ['Jasmine Pearls', 'Hand-rolled and scented seven times', 2400],
    ['White Peony', 'Buds and leaves, melon and hay', 2200],
    ['Silver Needle', 'Buds only, very delicate', 3400],
    ['Tie Guan Yin', 'Light oolong, orchid scent', 2500],
    ['Milk Oolong', 'Creamy without any milk', 2300],
    ['Da Hong Pao', 'Dark cliff oolong, mineral', 3900],
    ['Darjeeling First Flush', 'Bright and floral', 2700],
    ['Assam Breakfast', 'Malty, takes milk well', 1300],
    ['Ceylon Uva', 'Brisk, with a hint of mint', 1400],
    ['Earl Grey', 'Black tea with bergamot oil', 1300],
    ['Lapsang Souchong', 'Dried over pine smoke', 1700],
    ['Shou Pu-erh 2016', 'Aged cake, earthy and smooth', 4200],
    ['Buckwheat', 'Toasted, no caffeine', 1000],
    ['Chrysanthemum', 'Whole flowers, honey notes', 1100],
    ['Rooibos Vanilla', 'Red bush with vanilla pods', 1200],
  ]),
  ...shelf('cups', [
    ['Celadon Cup', 'Crackled glaze, 120 ml', 2800],
    ['White Porcelain Cup', 'Thin rim, 100 ml', 2400],
    ['Glass Teapot', 'With a fine steel strainer, 600 ml', 4600],
    ['Travel Set', 'Pot and two cups in a felt pouch', 5400],
  ]),
  ...shelf('snacks', [
    ['Yakgwa', 'Honey cookies, box of 8', 1600],
    ['Red Bean Yokan', 'Firm jelly, two bars', 1400],
    ['Sesame Crisps', 'Thin and toasted', 900],
    ['Citrus Peel', 'Candied yuzu and orange', 1100],
    ['Shortbread', 'Salted butter, box of 10', 1300],
    ['Rice Crackers', 'Soy glaze, 12 pieces', 800],
    ['Chestnut Cake', 'Steamed, serves four', 2100],
    ['Black Sugar Fudge', 'Okinawan sugar, 150 g', 1000],
  ]),
];
