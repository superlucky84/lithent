export type Category = 'tea' | 'cups' | 'snacks';

export type Product = {
  id: string;
  category: Category;
  name: string;
  note: string;
  /** In cents. */
  price: number;
};
