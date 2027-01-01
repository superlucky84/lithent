import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  h,
  lmount,
  mountCallback,
  nextTick,
  render as mountDom,
  type WDom,
} from 'lithent';
import { lstate, computed } from 'lithent/helper';
import { renderToString } from 'lithent/ssr';
import { AgentScope, createAgentBridge } from 'lithent/agent';
import { createStore } from 'state-ref';
import { pipe, SideEffect } from 'fp-pack';
import {
  component,
  defineAction,
  draftReview,
  render,
  withActions,
  withDerived,
  withEffect,
  withGuard,
  withInspection,
  withLatestTask,
  withState,
  withStore,
} from '../index';
import {
  withDebounce,
  withKeyboardShortcut,
  withPagination,
} from '../behaviors';

afterEach(() => {
  vi.useRealTimers();
});

interface CatalogItem {
  id: string;
  name: string;
  category: 'pasta' | 'soup' | 'salad';
  price: number;
}

const CATALOG_FIXTURE: CatalogItem[] = [
  { id: 'p1', name: 'Carbonara', category: 'pasta', price: 16 },
  { id: 'p2', name: 'Cacio e Pepe', category: 'pasta', price: 14 },
  { id: 'p3', name: 'Pesto Trofie', category: 'pasta', price: 15 },
  { id: 's1', name: 'Tomato Bisque', category: 'soup', price: 11 },
  { id: 's2', name: 'French Onion', category: 'soup', price: 12 },
  { id: 'l1', name: 'Caesar Crunch', category: 'salad', price: 13 },
];

/** Minimal Layer 2 layout primitives (mirrors createLithent/shared/ui/Layout.tsx). */
const Stack = (
  props: { gap?: string; class?: string },
  children: WDom[] = []
) => (
  <div
    class={props.class ? `stack ${props.class}` : 'stack'}
    data-gap={props.gap}
  >
    {children}
  </div>
);

const Row = (
  props: { gap?: string; justify?: string; class?: string },
  children: WDom[] = []
) => (
  <div
    class={props.class ? `row ${props.class}` : 'row'}
    data-gap={props.gap}
    data-justify={props.justify}
  >
    {children}
  </div>
);

describe('Phase 8 dogfooding: complex 2.0 Pipeline pages', () => {
  it('Page 1 — Catalog Search + Debounce + Pagination + Async withLatestTask + SSR + 1.x lmount parity', async () => {
    vi.useFakeTimers();

    const resolvers = new Map<string, (items: CatalogItem[]) => void>();
    const fetchCatalog = (query: string) =>
      new Promise<CatalogItem[]>(resolve => {
        resolvers.set(query, resolve);
      });

    // Lithent 2.0 Pipeline version (zero manual parameter annotations)
    const CatalogPipeline = component<{ initialItems: CatalogItem[] }>(init =>
      pipe(
        init,
        withState('query', ''),
        withState('category', 'all' as 'all' | CatalogItem['category']),
        withState('items', init.props().initialItems),
        withState('loading', false),
        withState('error', '' as string),
        withDebounce('debouncedQuery', c => c.query.v, 150),
        withLatestTask('searchTask'),
        withEffect(
          c => {
            const q = c.debouncedQuery.v.trim();
            if (!q) {
              c.items.v = c.props().initialItems;
              c.loading.v = false;
              c.error.v = '';
              return;
            }
            c.error.v = '';
            void c.searchTask.run(() => fetchCatalog(q), {
              pending: p => {
                c.loading.v = p;
              },
              success: results => {
                c.items.v = results;
              },
              error: err => {
                c.error.v = err instanceof Error ? err.message : String(err);
              },
            });
          },
          c => [c.debouncedQuery.v]
        ),
        withDerived('filtered', c =>
          c.category.v === 'all'
            ? c.items.v
            : c.items.v.filter(item => item.category === c.category.v)
        ),
        withPagination({
          items: c => c.filtered.v,
          pageSize: 2,
        }),
        withActions(c => ({
          setQuery: (next: string) => {
            c.query.v = next;
          },
          setCategory: (next: 'all' | CatalogItem['category']) => {
            c.category.v = next;
          },
        })),
        withGuard(
          c => c.error.v.length > 0,
          c => (
            <section class="catalog-error" role="alert">
              Error: {c.error.v}
            </section>
          )
        ),
        render(c => (
          <Stack gap="4" class="catalog">
            <Row gap="2" justify="between">
              <input
                type="search"
                class="search-input"
                value={c.query.v}
                onInput={(e: Event) =>
                  c.actions.setQuery((e.target as HTMLInputElement).value)
                }
              />
              <button
                type="button"
                class="filter-pasta"
                onClick={() => c.actions.setCategory('pasta')}
              >
                Pasta
              </button>
              <button
                type="button"
                class="next-page"
                disabled={!c.pagination.hasNext.v}
                onClick={c.pagination.next}
              >
                Next
              </button>
            </Row>
            <p class="status">
              {c.loading.v
                ? 'Loading...'
                : `Page ${c.pagination.page.v}/${c.pagination.totalPages.v} (${c.filtered.v.length} items)`}
            </p>
            <ul class="results">
              {c.pagination.pageItems.v.map(item => (
                <li key={item.id}>{item.name}</li>
              ))}
            </ul>
          </Stack>
        ))
      )
    );

    // 1.x lmount baseline for side-by-side behavioral parity
    const CatalogLegacy = lmount<{ initialItems: CatalogItem[] }>(props => {
      const category = lstate<'all' | CatalogItem['category']>('all');
      const items = lstate<CatalogItem[]>(props.initialItems);
      const page = lstate(1);
      const pageSize = 2;

      const filtered = computed(() =>
        category.value === 'all'
          ? items.value
          : items.value.filter(item => item.category === category.value)
      );
      const totalPages = computed(() =>
        Math.max(1, Math.ceil(filtered.value.length / pageSize))
      );
      const clampedPage = computed(() =>
        Math.min(Math.max(1, page.value), totalPages.value)
      );
      const pageItems = computed(() => {
        const start = (clampedPage.value - 1) * pageSize;
        return filtered.value.slice(start, start + pageSize);
      });

      mountCallback(() => () => {
        /* manual timer/cancellation teardown would live here */
      });

      return () => (
        <div class="catalog-legacy">
          <p class="status">
            Page {clampedPage.value}/{totalPages.value} ({filtered.value.length}{' '}
            items)
          </p>
          <ul class="results">
            {pageItems.value.map(item => (
              <li key={item.id}>{item.name}</li>
            ))}
          </ul>
          <button
            type="button"
            class="filter-pasta"
            onClick={() => {
              category.value = 'pasta';
            }}
          >
            Pasta
          </button>
          <button
            type="button"
            class="next-page"
            onClick={() => {
              page.value = Math.min(totalPages.value, page.value + 1);
            }}
          >
            Next
          </button>
        </div>
      );
    });

    // SSR parity check (deterministic markup before hydration)
    const ssrHtml = renderToString(
      <CatalogPipeline initialItems={CATALOG_FIXTURE} />
    );
    expect(ssrHtml).toContain('Page 1/3 (6 items)');
    expect(ssrHtml).toContain('Carbonara');
    expect(ssrHtml).toContain('Cacio e Pepe');
    expect(ssrHtml).not.toContain('Pesto Trofie');

    // Mount both 2.0 Pipeline and 1.x baseline to verify parity
    const host = document.createElement('div');
    const legacyHost = document.createElement('div');
    const destroy = mountDom(
      <CatalogPipeline initialItems={CATALOG_FIXTURE} />,
      host
    );
    const destroyLegacy = mountDom(
      <CatalogLegacy initialItems={CATALOG_FIXTURE} />,
      legacyHost
    );

    expect(host.querySelector('.status')?.textContent).toBe(
      legacyHost.querySelector('.status')?.textContent
    );

    // Move to page 2, then filter to pasta (3 items -> 2 pages)
    (host.querySelector('.next-page') as HTMLButtonElement).click();
    (legacyHost.querySelector('.next-page') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.status')?.textContent).toBe(
      'Page 2/3 (6 items)'
    );
    expect(host.querySelector('.status')?.textContent).toBe(
      legacyHost.querySelector('.status')?.textContent
    );

    (host.querySelector('.filter-pasta') as HTMLButtonElement).click();
    (legacyHost.querySelector('.filter-pasta') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.status')?.textContent).toBe(
      'Page 2/2 (3 items)'
    );
    expect(host.querySelector('.status')?.textContent).toBe(
      legacyHost.querySelector('.status')?.textContent
    );

    // Out-of-order async search: first 'car' then 'pesto' -> stale 'car' is discarded
    const input = host.querySelector('.search-input') as HTMLInputElement;
    input.value = 'car';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    vi.advanceTimersByTime(150);
    await nextTick();
    expect(host.querySelector('.status')?.textContent).toBe('Loading...');

    input.value = 'pesto';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    vi.advanceTimersByTime(150);
    await nextTick();

    // Resolve newer request first, then stale request
    resolvers.get('pesto')!([CATALOG_FIXTURE[2]]);
    await Promise.resolve();
    await nextTick();
    expect(host.querySelector('.results')?.textContent).toBe('Pesto Trofie');

    resolvers.get('car')!([CATALOG_FIXTURE[0]]);
    await Promise.resolve();
    await nextTick();
    // Latest-wins: stale 'car' did NOT overwrite 'pesto'
    expect(host.querySelector('.results')?.textContent).toBe('Pesto Trofie');
    expect(host.querySelector('.status')?.textContent).toBe(
      'Page 1/1 (1 items)'
    );

    destroy();
    destroyLegacy();
  });

  it('Page 2 — Order Checkout Form Validation + agentDraft + draftReview + SideEffect rollback + KeyboardShortcut', async () => {
    const orderStore = createStore({
      customerName: 'Ada Lovelace',
      email: 'ada@example.com',
      quantity: 2,
      promoCode: '',
      total: 40,
      internalAudit: 'untouched',
    });

    const bridge = createAgentBridge();
    const submitted: Array<{ email: string; quantity: number; total: number }> =
      [];

    const OrderCheckout = component(init =>
      pipe(
        init,
        withStore(orderStore, { agentDraft: true }),
        withState('submittedCount', 0),
        withState('submitError', ''),
        withDerived('validationErrors', c => {
          const errors: string[] = [];
          if (!c.store.customerName.value.trim()) {
            errors.push('Customer name is required');
          }
          if (!c.store.email.value.includes('@')) {
            errors.push('Valid email is required');
          }
          if (c.store.quantity.value < 1 || c.store.quantity.value > 20) {
            errors.push('Quantity must be between 1 and 20');
          }
          return errors;
        }),
        withDerived('isValid', c => c.validationErrors.v.length === 0),
        withDerived('computedTotal', c => {
          const unit = 20;
          const discount = c.store.promoCode.value === 'SAVE10' ? 0.9 : 1;
          return Math.round(c.store.quantity.value * unit * discount);
        }),
        withActions(c => ({
          setQuantity: (qty: number) => {
            c.store.quantity.value = qty;
            c.store.total.value = c.computedTotal.v;
          },
          submitOrder: () => {
            if (!c.isValid.v) {
              c.submitError.v = c.validationErrors.v.join('; ');
              return;
            }
            c.submitError.v = '';
            c.store.total.value = c.computedTotal.v;
            submitted.push({
              email: c.store.email.value,
              quantity: c.store.quantity.value,
              total: c.store.total.value,
            });
            c.submittedCount.v += 1;
          },
        })),
        withActions(c => ({
          proposeDiscountOrder: defineAction({
            description: 'Update quantity and apply promo code in draft',
            writes: ['store.quantity', 'store.promoCode', 'store.total'],
            params: {
              quantity: { type: Number, required: true },
              promoCode: { type: String },
            },
            run: ({ quantity, promoCode }) => {
              if (quantity < 1 || quantity > 20) {
                return SideEffect.of(
                  () => 'Quantity out of allowed range',
                  'validation-error'
                );
              }
              c.store.quantity.value = quantity;
              if (typeof promoCode === 'string') {
                c.store.promoCode.value = promoCode;
              }
              c.store.total.value = c.computedTotal.v;
              return { total: c.store.total.value };
            },
          }),
          illegalAuditWrite: defineAction({
            description: 'Attempt to mutate undeclared field',
            writes: ['store.promoCode'],
            run: () => {
              c.store.internalAudit.value = 'tampered';
            },
          }),
        })),
        withInspection('order_checkout'),
        withKeyboardShortcut('Escape', c => {
          c.submitError.v = '';
        }),
        render(c => (
          <Stack gap="4" class="checkout">
            <p class="total">Total: ${c.computedTotal.v}</p>
            {c.validationErrors.v.length > 0 && (
              <ul class="errors" role="alert">
                {c.validationErrors.v.map(err => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            )}
            {c.submitError.v && <p class="submit-error">{c.submitError.v}</p>}
            <Row gap="2">
              <button
                type="button"
                class="inc-qty"
                onClick={() =>
                  c.actions.setQuantity(c.store.quantity.value + 1)
                }
              >
                +1 Qty
              </button>
              <button
                type="button"
                class="submit-btn"
                onClick={c.actions.submitOrder}
              >
                Place Order ({c.submittedCount.v})
              </button>
            </Row>
            {draftReview(c)}
          </Stack>
        ))
      )
    );

    const root = document.createElement('div');
    document.body.appendChild(root);
    const destroy = mountDom(
      <AgentScope bridge={bridge}>
        <OrderCheckout />
      </AgentScope>,
      root
    );

    const live = orderStore();

    // 1. Out-of-scope write rolls back cleanly
    const illegal = await bridge.callTool('illegalAuditWrite', {});
    expect(illegal.ok).toBe(false);
    expect(live.internalAudit.value).toBe('untouched');

    // 2. SideEffect validation failure rolls back cleanly
    const invalidProposal = await bridge.callTool('proposeDiscountOrder', {
      quantity: 99,
      promoCode: 'SAVE10',
    });
    expect(invalidProposal.ok).toBe(false);
    expect(live.quantity.value).toBe(2);
    expect(live.promoCode.value).toBe('');

    // 3. Valid agent proposal opens draftReview without mutating live store
    const proposal = await bridge.callTool('proposeDiscountOrder', {
      quantity: 5,
      promoCode: 'SAVE10',
    });
    await nextTick();
    expect(proposal.ok).toBe(true);
    expect(live.quantity.value).toBe(2);
    expect(root.querySelector('section')).not.toBeNull();

    // 4. Approve proposal -> live store receives qty=5, promoCode='SAVE10', total=90
    const applyBtn = Array.from(root.querySelectorAll('button')).find(
      b => b.textContent === 'Apply'
    )!;
    applyBtn.click();
    await nextTick();
    expect(live.quantity.value).toBe(5);
    expect(live.promoCode.value).toBe('SAVE10');
    expect(live.total.value).toBe(90);

    // 5. Human submits validated order
    (root.querySelector('.submit-btn') as HTMLButtonElement).click();
    await nextTick();
    expect(submitted).toEqual([
      { email: 'ada@example.com', quantity: 5, total: 90 },
    ]);

    // 6. Keyboard Escape clears submitError
    live.email.value = 'not-an-email';
    await nextTick();
    (root.querySelector('.submit-btn') as HTMLButtonElement).click();
    await nextTick();
    expect(root.querySelector('.submit-error')?.textContent).toContain(
      'Valid email is required'
    );
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(root.querySelector('.submit-error')).toBeNull();

    destroy();
    root.remove();
  });

  it('Page 3 — Workspace Ticket Triage Dashboard (Search + Pagination + Async Detail + agentDraft + SSR)', async () => {
    interface Ticket {
      id: string;
      title: string;
      priority: 'low' | 'medium' | 'high';
      assignee: string;
    }

    const triageStore = createStore<{
      selectedId: string;
      assignee: string;
      priority: 'low' | 'medium' | 'high';
    }>({
      selectedId: 'T-1',
      assignee: 'unassigned',
      priority: 'medium',
    });

    const tickets: Ticket[] = [
      {
        id: 'T-1',
        title: 'Fix SSR hydration warning',
        priority: 'high',
        assignee: 'unassigned',
      },
      {
        id: 'T-2',
        title: 'Add scoped CSS docs',
        priority: 'medium',
        assignee: 'mina',
      },
      {
        id: 'T-3',
        title: 'Audit widget bundle size',
        priority: 'low',
        assignee: 'jin',
      },
      {
        id: 'T-4',
        title: 'Verify dual-core routing',
        priority: 'high',
        assignee: 'unassigned',
      },
    ];

    const detailResolvers = new Map<string, (notes: string) => void>();
    const loadDetail = (id: string) =>
      new Promise<string>(resolve => {
        detailResolvers.set(id, resolve);
      });

    const bridge = createAgentBridge();

    const TriageDashboard = component<{ tickets: Ticket[] }>(init =>
      pipe(
        init,
        withStore(triageStore, { agentDraft: true }),
        withState('search', ''),
        withState('detailNotes', 'Select a ticket to inspect'),
        withState('submitting', false),
        withDerived('matching', c => {
          const q = c.search.v.trim().toLowerCase();
          return q
            ? c.props().tickets.filter(t => t.title.toLowerCase().includes(q))
            : c.props().tickets;
        }),
        withPagination({ items: c => c.matching.v, pageSize: 2 }),
        withLatestTask('detailTask'),
        withActions(c => ({
          setSearch: (q: string) => {
            c.search.v = q;
          },
          selectTicket: (id: string) => {
            c.store.selectedId.value = id;
            void c.detailTask.run(() => loadDetail(id), {
              success: notes => {
                c.detailNotes.v = notes;
              },
            });
          },
        })),
        withActions(c => ({
          proposeTriage: defineAction({
            description:
              'Propose assignee and priority update for active ticket',
            writes: ['store.assignee', 'store.priority'],
            params: {
              assignee: { type: String, required: true },
              priority: { type: String, required: true },
            },
            run: ({ assignee, priority }) => {
              if (!['low', 'medium', 'high'].includes(priority)) {
                return SideEffect.of(
                  () => 'Invalid priority',
                  'invalid-priority'
                );
              }
              c.store.assignee.value = assignee;
              c.store.priority.value = priority as 'low' | 'medium' | 'high';
              return { assignee, priority };
            },
          }),
        })),
        render(c => (
          <Stack gap="4" class="triage">
            <Row gap="2" justify="between">
              <input
                type="search"
                class="triage-search"
                value={c.search.v}
                onInput={(e: Event) =>
                  c.actions.setSearch((e.target as HTMLInputElement).value)
                }
              />
              <span class="page-info">
                {c.pagination.page.v}/{c.pagination.totalPages.v}
              </span>
            </Row>
            <ul class="ticket-list">
              {c.pagination.pageItems.v.map(t => (
                <li key={t.id}>
                  <button
                    type="button"
                    class={`ticket-${t.id}`}
                    onClick={() => c.actions.selectTicket(t.id)}
                  >
                    {t.id}: {t.title}
                  </button>
                </li>
              ))}
            </ul>
            <p class="detail-notes">{c.detailNotes.v}</p>
            <p class="triage-meta">
              {c.store.selectedId.value} · {c.store.assignee.value} ·{' '}
              {c.store.priority.value}
            </p>
            {draftReview(c)}
          </Stack>
        ))
      )
    );

    // SSR output includes first page of tickets cleanly
    const html = renderToString(<TriageDashboard tickets={tickets} />);
    expect(html).toContain('T-1: Fix SSR hydration warning');
    expect(html).toContain('1/2');

    const root = document.createElement('div');
    const destroy = mountDom(
      <AgentScope bridge={bridge}>
        <TriageDashboard tickets={tickets} />
      </AgentScope>,
      root
    );

    // Rapidly click T-1 then T-2: latest detail response wins
    (root.querySelector('.ticket-T-1') as HTMLButtonElement).click();
    (root.querySelector('.ticket-T-2') as HTMLButtonElement).click();
    detailResolvers.get('T-2')!('Docs checklist ready');
    detailResolvers.get('T-1')!('Stale hydration trace');
    await Promise.resolve();
    await nextTick();
    expect(root.querySelector('.detail-notes')?.textContent).toBe(
      'Docs checklist ready'
    );

    // Agent proposes triage update -> human approves
    const res = await bridge.callTool('proposeTriage', {
      assignee: 'sora',
      priority: 'high',
    });
    await nextTick();
    expect(res.ok).toBe(true);
    expect(triageStore().assignee.value).toBe('unassigned');

    const applyBtn = Array.from(root.querySelectorAll('button')).find(
      b => b.textContent === 'Apply'
    )!;
    applyBtn.click();
    await nextTick();
    expect(root.querySelector('.triage-meta')?.textContent).toContain(
      'T-2 · sora · high'
    );

    destroy();
  });
});
