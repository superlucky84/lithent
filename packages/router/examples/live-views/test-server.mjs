import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempDisposableSync(join(tmpdir(), 'view-e2e-'));
process.on('exit', () => directory.remove());
process.once('SIGTERM', () => process.exit(0));
process.env.VIEWS_DB = join(directory.path, 'test.sqlite');
await import('./seed.mjs');
await import('./server.mjs');
