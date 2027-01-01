import { pipe } from 'fp-pack';
import {
  component,
  defineAction,
  draftReview,
  render,
  withActions,
  withDerived,
  withStore,
} from '@lithent/fp';
import { cartStore } from './store';
import { Row, Stack } from './ui';
import './CartWidget.scoped.css';

/**
 * Drop-in Lithent 2.0 micro-widget mounted inside a legacy page.
 * Human clicks update `cartStore` immediately; AI agent calls through
 * `getSharedAgentBridge()` run in a `state-ref/draft` transaction with
 * inline diff review.
 */
export const CartWidget = component(init =>
  pipe(
    init,
    withStore(cartStore, { agentDraft: true }),
    withDerived(
      'label',
      c =>
        `${c.store.items.value} ${c.store.items.value === 1 ? 'item' : 'items'}`
    ),
    withActions(c => ({
      addOne: () => {
        c.store.items.value += 1;
      },
      proposeCartUpdate: defineAction({
        description: 'Propose an updated cart item count and shipping note',
        writes: ['store.items', 'store.note'],
        params: {
          add: { type: Number, required: true },
          note: { type: String },
        },
        run: ({ add, note }) => {
          c.store.items.value = Math.max(0, c.store.items.value + add);
          if (typeof note === 'string' && note.trim()) {
            c.store.note.value = note.trim();
          }
          return {
            items: c.store.items.value,
            note: c.store.note.value,
          };
        },
      }),
    })),
    render(c => (
      <section class="card">
        <Stack gap="4">
          <Row justify="between" align="center" gap="3">
            <Stack gap="1">
              <h3 class="title">Shared Cart Widget</h3>
              <p class="summary">
                {c.label.v} · {c.store.note.value}
              </p>
            </Stack>
            <button
              type="button"
              class="btn btn-primary"
              onClick={c.actions.addOne}
            >
              +1 from Widget
            </button>
          </Row>
          {draftReview(c)}
        </Stack>
      </section>
    ))
  )
);
