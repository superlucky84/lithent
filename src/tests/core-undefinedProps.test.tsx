import { describe, it, expect } from 'vitest';
import { h, render, mount } from '@/index';
import type { WDom } from '@/index';

// A prop that becomes `undefined` is a prop that is not there, as in the
// first render. It used to stay as the text "undefined": in an attribute
// (`aria-current="undefined"`, `href="undefined"`) or in a property. A prop
// that is gone from the props object takes the same way. Runs on both cores
// (the concurrent runner includes src/tests).

type Props = Record<string, unknown>;

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0));
};

/** Draws `<tag {...props} />`. Returns its element and a way to redraw it. */
const draw = (tag: string, first: Props, children: () => WDom[] = () => []) => {
  let props = first;
  let redraw = () => {};
  const Host = mount(renew => {
    redraw = renew;
    return () => h(tag, props, ...children());
  });
  const wrap = document.createElement('div');
  render(<Host />, wrap);
  return {
    wrap,
    element: wrap.firstElementChild as HTMLElement & Props,
    update: async (next: Props) => {
      props = next;
      redraw();
      await flush();
    },
  };
};

const cases: [tag: string, key: string, value: unknown, others?: Props][] = [
  ['a', 'aria-current', 'page'],
  ['a', 'href', '/x'],
  ['div', 'class', 'x'],
  ['div', 'className', 'x'],
  ['div', 'title', 'x'],
  ['div', 'hidden', true],
  ['div', 'innerHTML', '<b>x</b>'],
  ['label', 'htmlFor', 'x'],
  ['input', 'placeholder', 'x'],
  ['input', 'maxLength', 5],
  ['input', 'type', 'checkbox'],
  ['input', 'value', 'x'],
  ['input', 'defaultValue', 'x'],
  ['input', 'valueAsNumber', 5, { type: 'number' }],
  ['input', 'disabled', true],
  ['input', 'checked', true, { type: 'checkbox' }],
  ['input', 'indeterminate', true, { type: 'checkbox' }],
  ['input', 'defaultChecked', true, { type: 'checkbox' }],
  ['textarea', 'value', 'x'],
  ['textarea', 'defaultValue', 'x'],
  ['option', 'selected', true],
  ['x-undefined', 'foo', 'x'],
  ['x-undefined', 'defaultValue', 'x'],
];

describe('a prop that becomes undefined', () => {
  for (const [tag, key, value, others] of cases)
    it(`leaves <${tag} ${key}> as without the prop`, async () => {
      const state = (element: Props & Element) => [
        element.outerHTML,
        element[key],
      ];
      const fresh = state(draw(tag, { ...others }).element);

      for (const without of [{ ...others, [key]: undefined }, { ...others }]) {
        const { element, update } = draw(tag, { ...others, [key]: value });
        expect(state(element)).not.toEqual(fresh);
        await update(without);
        expect(state(element)).toEqual(fresh);
        await update({ ...others, [key]: value });
        expect(state(element)).not.toEqual(fresh);
      }
    });

  it('empties a style, as text and as an object', async () => {
    for (const style of ['color:red', { color: 'red' }]) {
      const { element, update } = draw('div', { style });
      expect(element.style.color).toBe('red');
      await update({ style: undefined });
      expect(element.getAttribute('style') || '').toBe('');
    }
  });

  it('empties one property of a style', async () => {
    const { element, update } = draw('div', {
      style: { color: 'red', top: '1px' },
    });
    await update({ style: { color: undefined, top: '1px' } });
    expect(element.getAttribute('style')).toBe('top: 1px;');
  });

  it('keeps the longhand that takes the place of its shorthand', async () => {
    const { element, update } = draw('div', { style: { margin: '1px' } });
    await update({ style: { marginTop: '2px' } });
    expect(element.getAttribute('style')).toBe('margin-top: 2px;');
  });

  it('removes a listener', async () => {
    let clicks = 0;
    const { element, update } = draw('button', { onClick: () => clicks++ });
    element.click();
    await update({ onClick: undefined });
    element.click();
    expect(clicks).toBe(1);
  });

  it('writes the prop that takes its place', async () => {
    const { element, update } = draw('div', { className: 'a' });
    await update({ className: undefined, class: 'b' });
    expect(element.outerHTML).toBe('<div class="b"></div>');
    await update({ className: 'c' });
    expect(element.outerHTML).toBe('<div class="c"></div>');
  });

  it('draws the children that take the place of innerHTML', async () => {
    let children: WDom[] = [];
    const { wrap, update } = draw(
      'div',
      { innerHTML: '<b>x</b>' },
      () => children
    );
    children = [h('i', {}, 'y')];
    await update({});
    expect(wrap.innerHTML).toBe('<div><i>y</i></div>');
  });

  it('draws an innerHTML that takes the place of the children', async () => {
    let children: (WDom | null)[] = [h('i', {}, 'y')];
    const { wrap, update } = draw('div', {}, () => children as WDom[]);
    children = [null];
    await update({ innerHTML: '<b>x</b>' });
    expect(wrap.innerHTML).toBe('<div><b>x</b></div>');
  });

  it('keeps the children of an innerHTML that drew nothing', async () => {
    for (const innerHTML of [null, false]) {
      const { wrap, update } = draw('p', { innerHTML }, () => [
        h('i', {}, 'y'),
      ]);
      await update({ innerHTML: undefined });
      expect(wrap.innerHTML).toBe('<p><i>y</i></p>');
    }
  });

  it('shows no choice in a select', async () => {
    const { element, update } = draw('select', { value: 'b' }, () =>
      ['a', 'b'].map(value => h('option', { value }, value))
    );
    expect(element.value).toBe('b');
    await update({ value: undefined });
    expect(element.value).toBe('');
  });

  it('empties a field, one with a default as well', async () => {
    for (const tag of ['input', 'textarea']) {
      const { element, update } = draw(tag, {
        defaultValue: 'first',
        value: 'x',
      });
      const form = document.createElement('form');
      form.append(element);
      await update({ defaultValue: 'first', value: undefined });
      expect(element.value).toBe('');
      // The default is there for a reset.
      form.reset();
      expect(element.value).toBe('first');
    }
  });

  it('empties a field that was drawn by the server', async () => {
    for (const tag of ['input', 'textarea']) {
      const { element, update } = draw(tag, {});
      // As hydration finds it: the server's text is the default.
      element.setAttribute('value', 'server');
      element.textContent = 'server';
      await update({ value: 'server' });
      await update({ value: undefined });
      expect(element.value).toBe('');
    }
  });

  it('keeps the other prop of the same attribute', async () => {
    const box = draw('input', {
      type: 'checkbox',
      defaultChecked: true,
      checked: true,
    });
    await box.update({ type: 'checkbox', defaultChecked: true });
    expect(box.element.checked).toBe(false);
    expect(box.element.defaultChecked).toBe(true);

    const two = draw('div', { class: 'base', className: 'x' });
    await two.update({ class: 'base' });
    expect(two.element.className).toBe('base');
    await two.update({ className: 'y' });
    expect(two.element.className).toBe('y');
  });

  it('leaves what the user typed in an input without a value', async () => {
    const { element, update } = draw('input', { value: 'x' });
    await update({ value: undefined });
    expect(element.value).toBe('');
    element.value = 'typed';
    await update({ value: undefined, title: 'x' });
    await update({ title: 'y' });
    expect(element.value).toBe('typed');
  });

  it('unsets the properties of a custom element, one like an input too', async () => {
    const seen: unknown[] = [];
    customElements.define(
      'x-undefined-input',
      class extends HTMLElement {
        defaultValue = 'default';
        get value(): unknown {
          return seen[seen.length - 1];
        }
        set value(value: unknown) {
          seen.push(value);
        }
      }
    );
    const { update } = draw('x-undefined-input', { value: 'x' });
    await update({ value: undefined });
    await update({ value: true });
    await update({});
    expect(seen).toEqual(['x', undefined, true, undefined]);
  });

  it('leaves undefined in a custom element that reflects its attribute', async () => {
    const reads: string[] = [];
    customElements.define(
      'x-undefined-reflect',
      class extends HTMLElement {
        static observedAttributes = ['tone'];
        kept: unknown;
        get tone(): unknown {
          reads.push('tone');
          return this.kept;
        }
        set tone(value: unknown) {
          this.kept = value;
          if (value !== undefined) this.setAttribute('tone', String(value));
        }
        attributeChangedCallback(_: string, __: unknown, value: unknown) {
          if (value !== String(this.kept)) this.kept = value;
        }
      }
    );
    const { element, update } = draw('x-undefined-reflect', { tone: 'warm' });
    expect(element.outerHTML).toContain('tone="warm"');
    await update({ tone: undefined });
    // Set only: a getter is the element's own code.
    expect(reads).toEqual([]);
    expect(element.kept).toBe(undefined);
    expect(element.hasAttribute('tone')).toBe(false);
  });

  it('writes htmlFor as "for" on a tag without that property', async () => {
    const { element, update } = draw('x-undefined', { htmlFor: 'a' });
    expect(element.outerHTML).toBe('<x-undefined for="a"></x-undefined>');
    await update({ htmlFor: undefined });
    expect(element.outerHTML).toBe('<x-undefined></x-undefined>');
  });

  it('keeps null and false as they were', async () => {
    const { element, update } = draw('a', { 'aria-current': 'page' });
    await update({ 'aria-current': false });
    expect(element.getAttribute('aria-current')).toBe('false');
    await update({ 'aria-current': null });
    expect(element.getAttribute('aria-current')).toBe('null');
  });

  it('does not touch the element while it stays undefined', async () => {
    const { element, update } = draw('a', { 'aria-current': undefined });
    element.setAttribute('aria-current', 'by hand');
    await update({ 'aria-current': undefined });
    await update({});
    expect(element.getAttribute('aria-current')).toBe('by hand');
  });
});
