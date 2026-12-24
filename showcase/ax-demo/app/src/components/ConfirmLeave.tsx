import { mount } from 'lithent';

type Props = { onStay: () => void; onLeave: () => void };

export const ConfirmLeave = mount<Props>(() => ({ onStay, onLeave }) => (
  <div class="backdrop">
    <div
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="leave-title"
    >
      <h2 id="leave-title">Leave without saving?</h2>
      <p>Your changes to the account will be lost.</p>
      <div class="actions">
        <button type="button" onClick={onStay}>
          Stay
        </button>
        <button type="button" class="primary" onClick={onLeave}>
          Leave
        </button>
      </div>
    </div>
  </div>
));
