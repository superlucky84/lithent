import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { lithentVitePlugin } from '../plugin';

/** The plugin hides reports nobody can act on, and only those. */
describe('build reports', () => {
  let root: string;

  const write = (file: string, code: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), code);
  };
  const writePackage = (name: string, code: string) => {
    write(
      `node_modules/${name}/package.json`,
      JSON.stringify({ name, type: 'module', main: 'index.js' })
    );
    write(`node_modules/${name}/index.js`, code);
  };

  /** Builds the app and returns the reports its own `onwarn` gets. */
  const reports = async () => {
    const found: string[] = [];
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [lithentVitePlugin()],
      build: {
        write: false,
        rolldownOptions: {
          input: join(root, 'src/entry.js'),
          onwarn: ({ code, message, id }) => {
            const name =
              code === 'IMPORT_IS_UNDEFINED' && /`(\w+)`/.exec(message);
            const file = id ? ` in ${id.slice(root.length + 1)}` : '';
            found.push(`${name ? name[1] : code}${file}`);
          },
        },
      },
    });
    return found.sort();
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'lithent-vite-')));
    write('package.json', '{"type":"module"}');
    writePackage('lithent', 'export const mount = () => 0;');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  // `@lithent/router` and `lithent/helper` read functions from the core that
  // only `lithent-concurrent` has. On the base core that is what they expect.
  it('hides the missing functions the lithent packages expect', async () => {
    writePackage(
      '@lithent/router',
      `import * as core from 'lithent';
       export const defer = fn => core.deferRender ? core.deferRender(fn) : fn();
       export const write = () => core.notifyStoreWrite?.();`
    );
    write(
      'src/entry.js',
      `import { defer, write } from '@lithent/router'; defer(write);`
    );

    expect(await reports()).toEqual([]);
  });

  it('hides the directives of packages', async () => {
    writePackage('client', `"use client";\nexport const name = 'client';`);
    write('src/entry.js', `import { name } from 'client'; console.log(name);`);

    expect(await reports()).toEqual([]);
  });

  it("leaves every other report to the app's own handler", async () => {
    writePackage(
      'other',
      `import * as core from 'lithent'; export const run = () => core.gone?.();`
    );
    write(
      'src/entry.js',
      `import * as core from 'lithent'; import { run } from 'other';
       run(); core.deferRender?.(run);`
    );

    expect(await reports()).toEqual([
      'deferRender in src/entry.js',
      'gone in node_modules/other/index.js',
    ]);
  });
});
