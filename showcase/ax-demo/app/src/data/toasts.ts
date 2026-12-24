import { store } from 'lithent/helper';

export type Toast = { id: number; text: string };

export const toastStore = store<{ list: Toast[] }>({ list: [] });

const toasts = toastStore();
let lastId = 0;

export const showToast = (text: string) => {
  const toast = { id: ++lastId, text };
  toasts.list = [...toasts.list, toast];
  setTimeout(() => {
    toasts.list = toasts.list.filter(({ id }) => id !== toast.id);
  }, 2500);
};
