// @vitest-environment node
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { createMemoryRouter } from '../index';
import { createLithentRecorder } from '../recorder';

it('can be imported and used without a document', async () => {
  expect(typeof window).toBe('undefined');
  const lithent = createLithentRecorder();
  const router = lithent.connect(createMemoryRouter, [
    { id: 'home', path: '/', loader: async () => 'data' },
  ]);
  await router.ready();
  expect(router.state.loaderData).toEqual({ home: 'data' });
  expect(lithent.captureTurnTrace().events.map(e => e.kind)).toEqual([
    'navigation',
    'loader',
  ]);
  lithent.dispose();
});

it('does not keep a router that the app let go', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const lithent = createLithentRecorder();
  const made: WeakRef<object>[] = [];
  for (let i = 0; i < 20; i++) {
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/', loader: async () => ({ i }) },
    ]);
    await router.ready();
    if (i % 2) router.dispose();
    made.push(new WeakRef(router));
  }
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    collect();
  }
  expect(made.filter(ref => ref.deref()).length).toBeLessThan(3);
  lithent.dispose();
});
