import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { SourceMap } from 'node:module';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { build, resolveConfig } from 'vite';
import type { ConfigEnv, Plugin, PluginOption, ResolvedConfig } from 'vite';
import { lithentTemplateVite } from '../plugin';
import { h } from 'lithent';
import { renderToString } from 'lithent/ssr';

interface TransformResult {
  code: string;
  map: any;
}

const normalizePluginOption = (option: PluginOption): Plugin[] => {
  if (Array.isArray(option)) {
    return option.flatMap(item => normalizePluginOption(item));
  }
  if (!option) {
    return [];
  }
  return [option as Plugin];
};

const createPlugins = (opts?: Parameters<typeof lithentTemplateVite>[0]) => {
  const option = lithentTemplateVite(opts);
  return normalizePluginOption(option).filter(Boolean);
};

type MinimalPlugin = Pick<
  Plugin,
  'config' | 'configResolved' | 'resolveId' | 'load' | 'transform'
>;

const runHook = async (
  plugin: MinimalPlugin,
  hookName: keyof MinimalPlugin,
  context: Record<string, unknown>,
  ...args: unknown[]
): Promise<unknown> => {
  const hook = plugin[hookName];
  if (!hook) {
    return undefined;
  }

  const invoke = async (entry: unknown): Promise<unknown> => {
    if (typeof entry === 'function') {
      return await (entry as (...a: unknown[]) => unknown).apply(context, args);
    }
    if (
      entry &&
      typeof entry === 'object' &&
      'handler' in entry &&
      typeof (entry as { handler: unknown }).handler === 'function'
    ) {
      return await (
        entry as { handler: (...a: unknown[]) => unknown }
      ).handler.apply(context, args);
    }
    return undefined;
  };

  if (Array.isArray(hook)) {
    let last: unknown;
    for (const entry of hook) {
      last = await invoke(entry);
    }
    return last;
  }

  return await invoke(hook);
};

const createPluginContext = () => ({
  warn: () => {},
  addWatchFile: () => {},
  getWatchFiles: () => [] as string[],
  resolve: async () => null,
  load: async () => null,
  transform: async () => null,
});

const setupPlugins = async (
  plugins: Plugin[],
  command: 'serve' | 'build' = 'serve'
): Promise<ResolvedConfig> => {
  const context = createPluginContext();
  const env: ConfigEnv = {
    command,
    mode: command === 'serve' ? 'development' : 'production',
    isSsrBuild: command === 'build',
  };

  const userConfig = {} as Parameters<typeof resolveConfig>[0];

  for (const plugin of plugins) {
    const result = await runHook(plugin, 'config', context, userConfig, env);
    if (result && typeof result === 'object') {
      Object.assign(userConfig, result as object);
    }
  }

  const resolved = (await resolveConfig(
    userConfig,
    command,
    env.mode
  )) as ResolvedConfig;

  await Promise.all(
    plugins.map(plugin => runHook(plugin, 'configResolved', context, resolved))
  );

  return resolved;
};

const runTransforms = async (
  plugins: Plugin[],
  initial: string,
  id: string
): Promise<TransformResult> => {
  const context = createPluginContext();

  let resolvedId = id;
  for (const plugin of plugins) {
    if (!plugin.resolveId) {
      continue;
    }
    const resolution = await runHook(
      plugin,
      'resolveId',
      context,
      resolvedId,
      undefined,
      {}
    );
    if (resolution == null) {
      continue;
    }
    if (typeof resolution === 'string') {
      resolvedId = resolution;
      break;
    }
    if (typeof resolution === 'object' && 'id' in resolution) {
      resolvedId = (resolution as { id: string }).id;
      break;
    }
  }

  let code = initial;
  let map: any = null;

  for (const plugin of plugins) {
    if (!plugin.load) {
      continue;
    }
    const loaded = await runHook(plugin, 'load', context, resolvedId);
    if (loaded == null) {
      continue;
    }
    if (typeof loaded === 'string') {
      code = loaded;
      map = null;
    } else if (loaded && typeof loaded === 'object') {
      const output = loaded as { code?: string; map?: unknown };
      if (typeof output.code === 'string') {
        code = output.code;
      }
      map = output.map ?? null;
    }
    break;
  }

  for (const plugin of plugins) {
    if (!plugin.transform) {
      continue;
    }
    const transformed = await runHook(
      plugin,
      'transform',
      context,
      code,
      resolvedId
    );
    if (transformed == null) {
      continue;
    }
    if (typeof transformed === 'string') {
      code = transformed;
      map = null;
    } else if (transformed && typeof transformed === 'object') {
      const output = transformed as { code?: string; map?: unknown };
      if (typeof output.code === 'string') {
        code = output.code;
      }
      map = output.map ?? null;
    }
  }

  return { code, map };
};

describe('lithentTemplateVite plugin', () => {
  let plugins: Plugin[];
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);

  beforeEach(async () => {
    plugins = createPlugins();
    await setupPlugins(plugins);
  });

  it('transforms l-for template with plain text content', async () => {
    const filePath = path.resolve(__dirname, './fixtures/view.ltsx');
    const code = await readFile(filePath, 'utf-8');
    const result = await runTransforms(plugins, code, filePath);

    expect(result.code).toContain('todos.map((todo, index) =>');
    const View = new Function(
      'h',
      `${result.code.replace('export ', '')}; return View;`
    )(h);
    expect(
      renderToString(h('ul', {}, View([{ text: 'todo', done: false }])))
    ).toBe(
      '<ul><li class="todo-item"><span class="todo-index">1.</span><span class="todo-text">todo</span><strong class="todo-status pending">Pending</strong></li></ul>'
    );
  });

  it('loads and executes a document with bare return, regex, directives and meaningful spaces', async () => {
    const filePath = path.resolve(__dirname, './fixtures/regressions.ltsx');
    const code = await readFile(filePath, 'utf-8');
    const result = await runTransforms(plugins, code, filePath);
    const View = new Function(
      'h',
      `${result.code.replace('export ', '')}; return View;`
    )(h);
    const html = renderToString(
      View(
        'Ada',
        [
          { visible: true, label: 'first' },
          { visible: false, label: 'hidden' },
        ],
        true
      )
    );
    expect(html).toBe(
      '<main data-id="regression" aria-label="Status" title="true"><p>Hello Ada!</p><p>https://example.com</p><ul><li>0: first</li></ul><span>yes</span></main>'
    );
  });

  it('builds executable templates and maps code after multiline markup to the original file', async () => {
    const file = path.resolve(__dirname, './fixtures/compiler-boundaries.ltsx');
    const source = await readFile(file, 'utf8');
    const output = await build({
      configFile: false,
      logLevel: 'silent',
      plugins: createPlugins(),
      build: {
        write: false,
        sourcemap: true,
        minify: false,
        lib: { entry: file, formats: ['cjs'] },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    if (!('output' in bundle)) throw Error('Expected a completed build');
    const chunk = bundle.output.find(entry => entry.type === 'chunk');
    if (!chunk || !chunk.map) throw Error('Expected a chunk with a source map');

    const exports = {};
    const { View, Compatibility, Scoped } = new Function(
      'exports',
      chunk.code + '\nreturn exports'
    )(exports);
    expect(renderToString(Scoped(h, true))).toBe('<p>0<b>7</b>3</p>');
    expect(renderToString(Scoped(h, false))).toBe('<p>0<i>7</i>3</p>');
    expect(renderToString(Compatibility(h, 8))).toBe(
      '<main>0<ul><li>4</li><li>6</li><li>8</li></ul></main>'
    );
    expect(renderToString(View(h, 'cached'))).toBe(
      '<main><p>1 &lt; 2 and 3 &lt; 4</p>cached<i>9</i><i>10</i></main>'
    );
    expect(renderToString(View(h, null))).toBe(
      '<main><p>1 &lt; 2 and 3 &lt; 4</p><b>new</b><i>9</i><i>10</i></main>'
    );

    expect(chunk.map.sourcesContent).toContain(source);
    const generated = chunk.code.split('\n');
    const original = source.split('\n');
    const declaration = /(?:const|var|let) afterMarkup\s*=/;
    const line = generated.findIndex(text => declaration.test(text));
    const sourceLine = original.findIndex(text => declaration.test(text));
    expect(line).toBeGreaterThanOrEqual(0);
    const map = new SourceMap(JSON.parse(chunk.map.toString()));
    expect(
      map.findEntry(line, generated[line].indexOf('afterMarkup'))
    ).toMatchObject({
      originalLine: sourceLine,
      originalColumn: original[sourceLine].indexOf('afterMarkup'),
    });
  });

  it('warns at the original file position of a nested directive', async () => {
    const file = path.resolve(__dirname, './fixtures/nested-error.ltsx');
    const warnings: string[] = [];
    await expect(
      runHook(
        plugins[0],
        'load',
        {
          ...createPluginContext(),
          warn: (message: string) => warnings.push(message),
        },
        file
      )
    ).rejects.toThrow();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(file + ' (line 3, column 16)');
    expect(warnings[0]).toContain('must follow');
  });

  it('skips transformation for non-matching files', async () => {
    const code = `<div>test</div>`;
    const result = await runTransforms(plugins, code, 'script.js');

    expect(result.code).toBe(code);
  });

  it('does not transform .tsx files by default', async () => {
    const code = `
      import { useState } from 'react';
      export const Example = ({ todos }) => (
        <div>
          <li l-for={(todo, index) in todos} class="todo-item">
            <span>{todo.text}</span>
          </li>
        </div>
      );
    `;
    const result = await runTransforms(plugins, code, 'component.tsx');
    expect(result.code).toBe(code);
  });

  it('allows configuring custom extensions', async () => {
    const customPlugins = createPlugins({ extensions: ['.foo'] });
    await setupPlugins(customPlugins);
    const filePath = path.resolve(__dirname, './fixtures/view.foo');
    const code = await readFile(filePath, 'utf-8');
    const result = await runTransforms(customPlugins, code, filePath);
    expect(result.code).toContain('todos.map((todo, index) =>');
  });
});
