import { describe, it, expect } from 'vitest';
import { Fragment, h, render, mount } from '@/index';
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
  ['input', 'disabled', true],
  ['input', 'checked', true, { type: 'checkbox' }],
  ['input', 'indeterminate', true, { type: 'checkbox' }],
  ['textarea', 'value', 'x'],
  ['option', 'selected', true],
  ['x-undefined', 'foo', 'x'],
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

  it('shows the text of a textarea that has one', async () => {
    const { element, update } = draw('textarea', { value: 'x' }, () => [
      h(Fragment, {}, 'text'),
    ]);
    await update({ value: undefined });
    expect(element.value).toBe('text');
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

  it('shows the default value of an input that has one', async () => {
    const { element, update } = draw('input', {
      defaultValue: 'first',
      value: 'x',
    });
    await update({ defaultValue: 'first', value: undefined });
    expect(element.value).toBe('first');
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
