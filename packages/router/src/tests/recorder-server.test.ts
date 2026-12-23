// @vitest-environment node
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
