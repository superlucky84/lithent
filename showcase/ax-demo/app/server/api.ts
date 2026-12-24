import { mkdir, readdir, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import type { Connect, Plugin } from 'vite';
import { products } from './products.ts';

/** Milliseconds each answer takes: always the same, so that runs are repeatable. */
const LATENCY = {
  products: { all: 200, tea: 900, cups: 120, snacks: 150 },
  product: 60,
  promo: 250,
  profile: 60,
  orders: 150,
};

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

const readJson = async (request: IncomingMessage) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
};

const middleware = (root: string): Connect.NextHandleFunction => {
  const reports = resolve(root, process.env.REPORTS_DIR ?? 'reports');
  let profile = { name: 'Mina Park', email: 'mina@example.com' };
  let orders = 1041;

  const answer = async (request: IncomingMessage, url: URL) => {
    const route = `${request.method} ${url.pathname}`;

    if (route === 'GET /api/products') {
      const category = url.searchParams.get('category') ?? 'all';
      await wait(
        LATENCY.products[category as keyof typeof LATENCY.products] ?? 0
      );
      return products.filter(
        product => category === 'all' || product.category === category
      );
    }
    if (route.startsWith('GET /api/products/')) {
      await wait(LATENCY.product);
      const id = url.pathname.split('/').at(-1);
      return products.find(product => product.id === id);
    }
    if (route === 'GET /api/promo') {
      await wait(LATENCY.promo);
      return {
        title: 'Spring harvest week',
        text: 'Free shipping on every tea until Sunday.',
      };
    }
    if (route === 'GET /api/profile') {
      await wait(LATENCY.profile);
      return profile;
    }
    if (route === 'PUT /api/profile') {
      profile = await readJson(request);
      await wait(LATENCY.profile);
      return profile;
    }
    if (route === 'POST /api/orders') {
      await wait(LATENCY.orders);
      return { number: ++orders };
    }
    if (route === 'POST /api/reports') {
      const tape = await readJson(request);
      await mkdir(reports, { recursive: true });
      const name = `report-${(await readdir(reports)).length + 1}.json`;
      await writeFile(resolve(reports, name), JSON.stringify(tape, null, 2));
      return { name };
    }
    return undefined;
  };

  return async (request, response: ServerResponse, next) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return next();
    try {
      const body = await answer(request, url);
      response.statusCode = body === undefined ? 404 : 200;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(body ?? { message: 'Not found' }));
    } catch (error) {
      next(error);
    }
  };
};

export const shopApi = (): Plugin => ({
  name: 'shop-api',
  configureServer: server => {
    server.middlewares.use(middleware(server.config.root));
  },
  configurePreviewServer: server => {
    server.middlewares.use(middleware(server.config.root));
  },
});
