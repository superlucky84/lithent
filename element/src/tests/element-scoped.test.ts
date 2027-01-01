import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, mount, ref } from 'lithent';
import { defineElement } from '@/index';
import {
  adoptScopedStyle,
  createScopeRef,
  mergeScopeRef,
  withScopeRef,
} from '@/scoped';

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

beforeEach(async () => {
  document.body.innerHTML = '';
  await new Promise<void>(resolve => queueMicrotask(resolve));
});

describe('lithent/element/scoped — adoptedStyleSheets path (RQ-8)', () => {
  const adopted = new WeakMap<ShadowRoot, unknown[]>();
  const created: { css: string[] }[] = [];

  beforeEach(() => {
    created.length = 0;
    Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
      configurable: true,
      get(this: ShadowRoot) {
        return adopted.get(this) || [];
      },
      set(this: ShadowRoot, sheets: unknown[]) {
        adopted.set(this, sheets);
      },
    });
    vi.stubGlobal(
      'CSSStyleSheet',
      class {
        css: string[] = [];
        constructor() {
          created.push(this);
        }
        replaceSync(text: string) {
          this.css.push(text);
        }
      }
    );
  });

  afterEach(() => {
    delete (ShadowRoot.prototype as unknown as Record<string, unknown>)
      .adoptedStyleSheets;
    vi.unstubAllGlobals();
  });

  it('lazily adopts scoped styles for conditional child components once per ShadowRoot and shares one CSSStyleSheet across instances', async () => {
    const childCss = '.badge:where([data-l-child001]){color:green}';
    const childRef = createScopeRef([['data-l-child001', childCss]]);
    const ChildBadge = () =>
      h('span', { class: 'badge', 'data-l-child001': '', ref: childRef }, 'OK');

    const parentCss = '.wrap:where([data-l-parent01]){display:grid}';
    const parentRef = createScopeRef([['data-l-parent01', parentCss]]);

    const controls: Array<(open: boolean) => void> = [];
    const Widget = mount(renew => {
      let show = false;
      controls.push(next => {
        show = next;
        renew();
      });
      return () =>
        h(
          'section',
          { class: 'wrap', 'data-l-parent01': '', ref: parentRef },
          show ? h(ChildBadge, {}) : null
        );
    });

    defineElement('scoped-lazy-widget', Widget);
    document.body.innerHTML =
      '<scoped-lazy-widget></scoped-lazy-widget><scoped-lazy-widget></scoped-lazy-widget>';
    await flush();

    const [a, b] = Array.from(document.querySelectorAll('scoped-lazy-widget'));

    // Parent sheet adopted into both ShadowRoots, sharing one CSSStyleSheet.
    expect(created.length).toBe(1);
    expect(created[0].css).toEqual([parentCss]);
    expect(a.shadowRoot!.adoptedStyleSheets).toEqual([created[0]]);
    expect(b.shadowRoot!.adoptedStyleSheets).toEqual([created[0]]);

    // Conditionally render ChildBadge in instance A only.
    controls[0](true);
    await flush();

    expect(created.length).toBe(2);
    expect(created[1].css).toEqual([childCss]);
    expect(a.shadowRoot!.adoptedStyleSheets).toEqual([created[0], created[1]]);
    expect(b.shadowRoot!.adoptedStyleSheets).toEqual([created[0]]);

    // Now render ChildBadge in instance B: reuses the exact same CSSStyleSheet.
    controls[1](true);
    await flush();
    expect(created.length).toBe(2);
    expect(b.shadowRoot!.adoptedStyleSheets).toEqual([created[0], created[1]]);

    // Re-rendering ChildBadge does not duplicate adoptedStyleSheets entries.
    controls[0](false);
    await flush();
    controls[0](true);
    await flush();
    expect(a.shadowRoot!.adoptedStyleSheets).toEqual([created[0], created[1]]);
  });

  it('works inside closed ShadowRoots via el.getRootNode()', async () => {
    let closedRoot: ShadowRoot | null = null;
    const userRef = ref<HTMLElement | null>(null);
    const closedCss = '.secret:where([data-l-closed01]){padding:8px}';

    const ClosedView = mount(
      () => () =>
        h(
          'div',
          {
            class: 'secret',
            'data-l-closed01': '',
            ref: mergeScopeRef(userRef, [['data-l-closed01', closedCss]]),
          },
          'hidden'
        )
    );

    defineElement('scoped-closed-widget', ClosedView, { shadow: 'closed' });
    const host = document.createElement('scoped-closed-widget');
    document.body.appendChild(host);
    await flush();

    expect(host.shadowRoot).toBeNull();
    expect(userRef.value).toBeInstanceOf(HTMLElement);
    closedRoot = userRef.value!.getRootNode() as ShadowRoot;
    expect(closedRoot).toBeInstanceOf(ShadowRoot);
    expect(closedRoot.adoptedStyleSheets).toHaveLength(1);
    expect(
      (closedRoot.adoptedStyleSheets[0] as unknown as { css: string[] }).css
    ).toEqual([closedCss]);
  });

  it('is a no-op in Light DOM without creating any CSSStyleSheet', async () => {
    const lightRef = createScopeRef([
      ['data-l-light001', '.box:where([data-l-light001]){margin:0}'],
    ]);
    const LightView = mount(
      () => () =>
        h(
          'div',
          { class: 'box', 'data-l-light001': '', ref: lightRef },
          'light'
        )
    );

    defineElement('scoped-light-widget', LightView, { shadow: false });
    document.body.innerHTML = '<scoped-light-widget></scoped-light-widget>';
    await flush();

    expect(created.length).toBe(0);
    expect(document.head.querySelectorAll('style').length).toBe(0);
    expect(adoptScopedStyle(document.body, 'data-l-light001', 'p{}')).toBe(
      false
    );
  });

  it('preserves user ref in withScopeRef without double-evaluating spread props', async () => {
    const userRef = ref<HTMLElement | null>(null);
    const spreadCss = '.sp:where([data-l-spread01]){color:navy}';
    const SpreadView = mount(
      () => () =>
        h(
          'div',
          withScopeRef({ class: 'sp', ref: userRef, id: 'kept' }, [
            ['data-l-spread01', spreadCss],
          ]),
          'spread'
        )
    );

    defineElement('scoped-spread-widget', SpreadView);
    document.body.innerHTML = '<scoped-spread-widget></scoped-spread-widget>';
    await flush();

    const host = document.querySelector('scoped-spread-widget')!;
    expect(userRef.value).toBeInstanceOf(HTMLElement);
    expect(userRef.value?.id).toBe('kept');
    expect(host.shadowRoot!.adoptedStyleSheets).toHaveLength(1);
  });

  it('updates cached CSSStyleSheet in place when CSS text changes (HMR)', async () => {
    const id = 'data-l-hmr00001';
    const v1 = `.hmr:where([${id}]){color:red}`;
    const v2 = `.hmr:where([${id}]){color:blue}`;

    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const inner = document.createElement('p');
    shadow.appendChild(inner);

    expect(adoptScopedStyle(inner, id, v1)).toBe(true);
    expect(adoptScopedStyle(inner, id, v1)).toBe(false);
    expect(shadow.adoptedStyleSheets).toHaveLength(1);

    // Same scope ID, updated CSS text: replaces sheet in place without duplicating.
    expect(adoptScopedStyle(inner, id, v2)).toBe(false);
    expect(shadow.adoptedStyleSheets).toHaveLength(1);
    expect(created).toHaveLength(1);
    expect(created[0].css).toEqual([v1, v2]);
  });

  it('isolates constructed CSSStyleSheet caches per ownerDocument (iframe / multi-document safety)', () => {
    const id = 'data-l-xdoc0001';
    const css = `.xdoc:where([${id}]){color:teal}`;

    // Primary document ShadowRoot
    const hostA = document.createElement('div');
    const shadowA = hostA.attachShadow({ mode: 'open' });
    const innerA = document.createElement('span');
    shadowA.appendChild(innerA);

    // Simulated secondary realm (iframe) with its own Document, ShadowRoot, and CSSStyleSheet constructor
    const iframeSheets: { realm: string; css: string[] }[] = [];
    class IframeCSSStyleSheet {
      realm = 'iframe';
      css: string[] = [];
      constructor() {
        iframeSheets.push(this);
      }
      replaceSync(text: string) {
        this.css.push(text);
      }
    }
    class IframeShadowRoot {
      ownerDocument: Document;
      adoptedStyleSheets: unknown[] = [];
      constructor(ownerDoc: Document) {
        this.ownerDocument = ownerDoc;
      }
    }
    const iframeDoc = {
      nodeType: 9,
      defaultView: {
        ShadowRoot: IframeShadowRoot,
        CSSStyleSheet: IframeCSSStyleSheet,
      },
    } as unknown as Document;
    const iframeShadow = new IframeShadowRoot(iframeDoc);
    const iframeNode = {
      ownerDocument: iframeDoc,
      getRootNode: () => iframeShadow,
    } as unknown as Node;

    expect(adoptScopedStyle(innerA, id, css)).toBe(true);
    expect(adoptScopedStyle(iframeNode, id, css)).toBe(true);

    // Each document constructed its own CSSStyleSheet from its own realm.
    expect(created).toHaveLength(1);
    expect(iframeSheets).toHaveLength(1);
    expect(shadowA.adoptedStyleSheets).toEqual([created[0]]);
    expect(iframeShadow.adoptedStyleSheets).toEqual([iframeSheets[0]]);
    expect(shadowA.adoptedStyleSheets[0]).not.toBe(
      iframeShadow.adoptedStyleSheets[0]
    );
  });

  it('preserves earlier refs across multiple spreads when withScopeRef uses preserveExisting=true', async () => {
    const firstRef = ref<HTMLElement | null>(null);
    const secondRef = ref<HTMLElement | null>(null);
    const entries = [
      ['data-l-multi001', '.m:where([data-l-multi001]){display:block}'],
    ] as const;

    // Second spread without `ref` leaves the first spread's merged ref intact.
    const mergedKeepFirst = {
      ...withScopeRef({ ref: firstRef, id: 'a' }, entries),
      ...withScopeRef({ class: 'm' }, entries, true),
    };
    const host1 = document.createElement('div');
    const shadow1 = host1.attachShadow({ mode: 'open' });
    const el1 = document.createElement('div');
    shadow1.appendChild(el1);
    (mergedKeepFirst.ref as { value: Node | null }).value = el1;
    expect(firstRef.value).toBe(el1);
    expect(shadow1.adoptedStyleSheets).toHaveLength(1);

    // Second spread with its own `ref` overrides and still adopts styles.
    const mergedOverride = {
      ...withScopeRef({ ref: firstRef }, entries),
      ...withScopeRef({ ref: secondRef }, entries, true),
    };
    const host2 = document.createElement('div');
    const shadow2 = host2.attachShadow({ mode: 'open' });
    const el2 = document.createElement('div');
    shadow2.appendChild(el2);
    (mergedOverride.ref as { value: Node | null }).value = el2;
    expect(secondRef.value).toBe(el2);
    expect(shadow2.adoptedStyleSheets).toHaveLength(1);
  });
});

describe('lithent/element/scoped — <style> fallback without adoptedStyleSheets', () => {
  it('prepends one deduplicated <style data-lithent-scoped> per scope id', async () => {
    const css = '.fb:where([data-l-fall0001]){font-weight:700}';
    const fbRef = createScopeRef([['data-l-fall0001', css]]);
    const FallbackView = mount(
      () => () =>
        h('p', { class: 'fb', 'data-l-fall0001': '', ref: fbRef }, 'fallback')
    );

    defineElement('scoped-fallback-widget', FallbackView);
    document.body.innerHTML =
      '<scoped-fallback-widget></scoped-fallback-widget>';
    await flush();

    const host = document.querySelector('scoped-fallback-widget')!;
    const styles = Array.from(
      host.shadowRoot!.querySelectorAll('style[data-lithent-scoped]')
    );
    expect(styles).toHaveLength(1);
    expect(styles[0].getAttribute('data-lithent-scoped')).toBe(
      'data-l-fall0001'
    );
    expect(styles[0].textContent).toBe(css);
  });

  it('handles special-character scope IDs in <style> fallback without selector DOMException', () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const inner = document.createElement('span');
    shadow.appendChild(inner);

    const trickyId = 'data-l-a"]b\\c';
    expect(adoptScopedStyle(inner, trickyId, '.x{color:red}')).toBe(true);
    expect(adoptScopedStyle(inner, trickyId, '.x{color:blue}')).toBe(false);

    const styles = shadow.querySelectorAll('style[data-lithent-scoped]');
    expect(styles).toHaveLength(1);
    expect(styles[0].getAttribute('data-lithent-scoped')).toBe(trickyId);
    expect(styles[0].textContent).toBe('.x{color:blue}');
  });
});
