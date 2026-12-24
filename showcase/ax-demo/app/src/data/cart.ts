import { store } from 'lithent/helper';
import type { Product } from '@/data/types';

export type CartLine = { product: Product; count: number };

const STORAGE_KEY = 'leaf-and-cup:cart';

const saved = (): CartLine[] => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
  } catch {
    return [];
  }
};

export const cartStore = store<{ lines: CartLine[] }>({ lines: saved() });

const cart = cartStore();

const update = (lines: CartLine[]) => {
  cart.lines = lines;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
};

export const countItems = (lines: CartLine[]) =>
  lines.reduce((sum, line) => sum + line.count, 0);

export const totalPrice = (lines: CartLine[]) =>
  lines.reduce((sum, line) => sum + line.count * line.product.price, 0);

/** Changes how many of a product are in the cart. A line at 0 is removed. */
export const addToCart = (product: Product, change = 1) => {
  const known = cart.lines.some(line => line.product.id === product.id);
  update(
    (known ? cart.lines : [...cart.lines, { product, count: 0 }])
      .map(line =>
        line.product.id === product.id
          ? { ...line, count: line.count + change }
          : line
      )
      .filter(line => line.count > 0)
  );
};

export const emptyCart = () => update([]);
