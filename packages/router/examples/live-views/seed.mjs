import { readFileSync } from 'node:fs';
import { openViews } from './app/storage.server.mjs';
const db = openViews();
try {
  db.save(
    'demo',
    'orders',
    readFileSync(new URL('./orders.js.txt', import.meta.url), 'utf8').trim(),
    ['readCount', 'increment']
  );
} finally {
  db.close();
}
