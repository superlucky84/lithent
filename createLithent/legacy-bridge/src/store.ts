import { createStore } from 'state-ref';

export interface CartState {
  items: number;
  note: string;
}

/** Shared state-ref store read and updated by both legacy host code and Lithent widgets. */
export const cartStore = createStore<CartState>({
  items: 1,
  note: 'Standard shipping',
});
