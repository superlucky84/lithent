import { describe, it, expect } from 'vitest';
import { h, mount, lmount, render } from '@/index';
import type { TagFunction, FragmentFunction } from '@/types';

/**
 * h checks a component's props against the props it declares, as JSX does:
 * `mount<{ title: string }>` takes `{ title }`, and missing, mistyped or
 * undeclared props do not compile. The type checks run in the build's type
 * check (tsc over src); vitest runs the calls that compile.
 */

const draw = (node: ReturnType<typeof h>) => {
  const host = document.createElement('div');
  render(node, host);
  return host.innerHTML;
};

describe('h — component props', () => {
  it('takes the props a mount component declares', () => {
    const Title = mount<{ title: string }>(
      (_renew, props) => () => h('h1', {}, props.title)
    );

    expect(draw(h(Title, { title: 'Hello' }))).toBe('<h1>Hello</h1>');
  });

  it('takes the props an lmount component declares, or any without a type', () => {
    const Title = lmount<{ title: string }>(
      props => () => h('h1', {}, props.title)
    );
    const Plain = lmount(() => () => h('hr', {}));

    expect(draw(h(Title, { title: 'Hello' }))).toBe('<h1>Hello</h1>');
    expect(draw(h(Plain, {}))).toBe('<hr>');
  });

  it('takes the props of a function component and of interface props', () => {
    interface CardProps {
      name: string;
    }
    const Name = (props: { name: string }) => h('b', {}, props.name);
    const Card = mount<CardProps>(
      (_renew, props) => () => h('p', {}, props.name)
    );

    expect(draw(h(Name, { name: 'a' }))).toBe('<b>a</b>');
    expect(draw(h(Card, { name: 'b' }))).toBe('<p>b</p>');
  });

  it('takes key on every tag and any props without a declared type', () => {
    const Row = mount<{ label: string }>(
      (_renew, props) => () => h('li', {}, props.label)
    );
    const Plain = mount(() => () => h('hr', {}));
    const tag: TagFunction | FragmentFunction | string = 'p';
    const rows = ['a', 'b'].map(label => h(Row, { key: label, label }));

    expect(draw(h('ul', { key: 'list' }, rows))).toBe(
      '<ul><li>a</li><li>b</li></ul>'
    );
    expect(draw(h(Plain, { anything: 1 }))).toBe('<hr>');
    expect(draw(h(tag, { id: 'x' }))).toBe('<p id="x"></p>');
  });

  it('takes any props when a tag does not declare them, as before', () => {
    const Title = mount<{ title: string }>(
      (_renew, props) => () => h('h1', {}, props.title)
    );
    const Footer = () => h('footer', {});
    // Casts written when h rejected components with declared props.
    const loose = Title as any;
    const never = Title as never;

    expect(draw(h(Footer, { id: 'f' }))).toBe('<footer></footer>');
    expect(draw(h(loose, { title: 'a', extra: 1 }))).toBe('<h1>a</h1>');
    expect(draw(h(never, { title: 'b', extra: 1 }))).toBe('<h1>b</h1>');
  });

  it('rejects props a component does not declare', () => {
    const Title = mount<{ title: string }>(
      (_renew, props) => () => h('h1', {}, props.title)
    );
    const Name = (props: { name: string }) => h('b', {}, props.name);
    const notAComponent = () => Symbol('x');

    // Type checks only: tsc fails if one of these compiles again.
    const rejected = [
      // @ts-expect-error title is required
      () => h(Title, {}),
      // @ts-expect-error title is a string
      () => h(Title, { title: 1 }),
      // @ts-expect-error Title does not declare extra
      () => h(Title, { title: 'x', extra: true }),
      // @ts-expect-error name is required
      () => h(Name, {}),
      // @ts-expect-error a tag is a string or a component
      () => h(notAComponent, {}),
    ];

    expect(rejected).toHaveLength(5);
  });
});
