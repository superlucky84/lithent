import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { writePlaceholder } from '../npm-placeholder.mjs';
import { releasePolicy } from '../release-packages.mjs';

const absent = { request: async () => null };

test('writes a 0.0.0 placeholder with only package.json and README for a package not on npm', async () => {
  const out = join(await mkdtemp(join(tmpdir(), 'placeholder-')), 'out');
  const result = await writePlaceholder('@lithent/router', out, {
    registry: absent,
  });
  assert.equal(result.out, out);
  assert.deepEqual((await readdir(out)).sort(), ['README.md', 'package.json']);
  const manifest = JSON.parse(
    await readFile(join(out, 'package.json'), 'utf8')
  );
  assert.equal(manifest.name, '@lithent/router');
  assert.equal(manifest.version, '0.0.0');
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(manifest.files, ['README.md']);
  assert.equal(
    manifest.repository.url,
    `git+https://github.com/${releasePolicy.repository}.git`
  );
  assert.equal(manifest.repository.directory, 'packages/router');
  for (const key of ['scripts', 'dependencies', 'main', 'exports', 'bin'])
    assert.equal(manifest[key], undefined, key);
  const readme = await readFile(join(out, 'README.md'), 'utf8');
  assert.match(readme, new RegExp(`@lithent/router@${result.version}`));
});

test('refuses a package that is already on npm, outside the policy, or an output directory in use', async () => {
  const root = await mkdtemp(join(tmpdir(), 'placeholder-'));
  await assert.rejects(
    writePlaceholder('lithent', join(root, 'a'), {
      registry: { request: async () => ({ name: 'lithent' }) },
    }),
    /Already on npm/
  );
  await assert.rejects(
    writePlaceholder('@lithent/unknown', join(root, 'b'), { registry: absent }),
    /Not in the release policy/
  );
  const used = join(root, 'c');
  await mkdir(used);
  await writeFile(join(used, 'keep.txt'), '');
  await assert.rejects(
    writePlaceholder('@lithent/router', used, { registry: absent }),
    /not empty/
  );
});

test('refuses a package whose version is not above the placeholder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'placeholder-'));
  await mkdir(join(root, 'packages/new'), { recursive: true });
  await writeFile(
    join(root, 'packages/new/package.json'),
    JSON.stringify({ name: '@lithent/new', version: '0.0.0', license: 'MIT' })
  );
  const policy = {
    repository: 'superlucky84/lithent',
    packages: [
      { name: '@lithent/new', directory: 'packages/new', baseline: '0.0.0' },
    ],
  };
  await assert.rejects(
    writePlaceholder('@lithent/new', join(root, 'out'), {
      root,
      policy,
      registry: absent,
    }),
    /must be above 0.0.0/
  );
});
