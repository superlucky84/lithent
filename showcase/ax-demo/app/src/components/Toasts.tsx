import { mount } from 'lithent';
import { toastStore } from '@/data/toasts';
import '@/components/toasts.css';

/** Messages that slide in above the tab bar. */
export const Toasts = mount(renew => {
  const toasts = toastStore(renew);

  return () => (
    <div class="toasts" role="status">
      {toasts.list.map(toast => (
        <p key={toast.id} class="toast">
          {toast.text}
        </p>
      ))}
    </div>
  );
});
