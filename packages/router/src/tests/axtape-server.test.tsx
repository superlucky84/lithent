// @vitest-environment node
import { expect, it } from 'vitest';
import { connectLithentAxtape } from '../axtape';
import { createMemoryRouter } from '../index';

it('@lithent/router/axtape works where there is no window', () => {
  const router = createMemoryRouter([{ path: '/' }]);
  const conn = connectLithentAxtape({ router });
  expect(conn.adapter.captureTurnTrace()).toMatchObject({
    recentRenews: [],
    router: { location: '/' },
  });
  expect(conn.getLatestTrace()).toBeNull();
  conn.dispose();
});
