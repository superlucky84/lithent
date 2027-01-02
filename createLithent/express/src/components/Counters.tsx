import { mount } from 'lithent';
import { pipe } from 'fp-pack';
import {
  component,
  render,
  withActions,
  withDerived,
  withState,
} from '@lithent/fp';
import { Stack } from '@/ui';
import './Counters.scoped.css';

const formatTimes = (count: number) =>
  count === 1 ? '1 time' : `${count} times`;

/** Lithent 2.0 Pipeline Golden Path: State -> Derived -> Actions -> Render. */
export const PipelineCounter = component(init =>
  pipe(
    init,
    withState('count', 0),
    withDerived('label', c => `Clicked ${formatTimes(c.count.v)}`),
    withActions(c => ({
      increase: () => {
        c.count.v += 1;
      },
    })),
    render(c => (
      <article class="card">
        <Stack gap="3">
          <h3 class="heading">Pipeline mode (2.0 Golden Path)</h3>
          <p class="desc">
            <code>@lithent/fp</code> + <code>fp-pack</code>. Linear vertical
            steps with zero type annotations.
          </p>
          <code class="code">
            withState(&apos;count&apos;, 0) → withActions
          </code>
          <button type="button" class="button" onClick={c.actions.increase}>
            {c.label.v}
          </button>
        </Stack>
      </article>
    ))
  )
);

/** Classic 1.x manual mode: interoperates directly with 2.0 pipeline components. */
export const ManualCounter = mount(renew => {
  let count = 0;

  const increase = () => {
    count += 1;
    renew();
  };

  return () => (
    <article class="card">
      <Stack gap="3">
        <h3 class="heading">Manual mode (1.x interop)</h3>
        <p class="desc">
          <code>mount</code> + a plain variable. You decide when to redraw.
        </p>
        <code class="code">count += 1; renew();</code>
        <button type="button" class="button" onClick={increase}>
          Clicked {formatTimes(count)}
        </button>
      </Stack>
    </article>
  );
});
