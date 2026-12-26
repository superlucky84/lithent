import { createServer } from 'node:http';
import { createServer as createViteServer } from 'vite';
import { sendResponse, toRequest } from '@lithent/router/node';

const port = Number(process.env.PORT ?? 24281);
const origin = 'http://127.0.0.1:' + port;
const vite = await createViteServer({
  root: import.meta.dirname,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
});
createServer((req, res) => {
  if (req.headers.host !== new URL(origin).host) {
    res.writeHead(403).end();
    return;
  }
  vite.middlewares(req, res, async error => {
    try {
      if (error) throw error;
      const { render } = await vite.ssrLoadModule('/app/entry.server.tsx');
      await sendResponse(res, await render(toRequest(req, res, { origin })));
    } catch (e) {
      console.error(e);
      res.writeHead(500).end('Unable to render');
    }
  });
}).listen(port, '127.0.0.1', () => console.log(origin + '/views/orders'));
