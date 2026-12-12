// server.js
import { readFileSync } from 'node:fs';
import express from 'express';
import { sendResponse, toRequest } from '@lithent/router/node';

const isDev = process.env.NODE_ENV !== 'production';
const app = express();
// Behind a proxy, `req.protocol` and `req.get('host')` follow its headers.
app.set('trust proxy', true);

let vite;
let assets;
let render;

if (isDev) {
  const { createServer } = await import('vite');
  vite = await createServer({
    server: { middlewareMode: true },
    // Express answers every page, the 404 page included.
    appType: 'custom',
  });
  // Vite first: modules, styles and HMR. Every other address is a page.
  app.use(vite.middlewares);
} else {
  const client = new URL('./dist/client/', import.meta.url);
  const read = file => JSON.parse(readFileSync(new URL(file, client), 'utf8'));
  const entry = read('.vite/manifest.json')['src/entry.client.tsx'].file;
  assets = {
    entry: `/${entry}`,
    manifest: read('lithent-router-manifest.json'),
  };
  ({ render } = await import('./dist/server/entry.server.js'));
  app.use(express.static('dist/client', { index: false }));
}

// One handler for every page: the router matches the address, runs the
// loaders and answers with the page, a redirect or the 404 / error page.
app.use(async (req, res, next) => {
  try {
    const request = toRequest(req, res, {
      origin: `${req.protocol}://${req.get('host')}`,
    });

    if (!isDev) return await sendResponse(res, await render(request, assets));

    const { render: renderDev } = await vite.ssrLoadModule(
      '/src/entry.server.tsx'
    );
    let response = await renderDev(request, { entry: '/src/entry.client.tsx' });
    if (response.headers.get('Content-Type')?.startsWith('text/html')) {
      // Adds Vite's client for HMR in development.
      const html = await vite.transformIndexHtml(
        req.originalUrl,
        await response.text()
      );
      response = new Response(html, response);
    }
    await sendResponse(res, response);
  } catch (error) {
    vite?.ssrFixStacktrace(error);
    next(error);
  }
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});
