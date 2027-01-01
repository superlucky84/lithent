import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import stripAnsi from 'strip-ansi';

const cli = fileURLToPath(new URL('./dist/cli.js', import.meta.url));
const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
);

function run(t, argument) {
  const cwd = mkdtempSync(join(tmpdir(), 'create-lithent-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // Use a local template so a regression cannot trigger a download.
  const template = join(cwd, 'template');
  mkdirSync(template);
  writeFileSync(join(template, 'package.json'), '{"name":"example"}');
  const stdout = execFileSync(
    process.execPath,
    [
      cli,
      argument,
      '--template',
      template,
      '--no-install',
      '--no-git-init',
      '--no-motion',
    ],
    {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: cwd, TEMP: cwd, TMP: cwd },
    }
  );
  return { cwd, stdout };
}

for (const flag of ['--version', '-V']) {
  test(`${flag} prints only the package version without creating a project`, t => {
    const { cwd, stdout } = run(t, flag);
    assert.equal(stdout.trim(), version);
    assert.deepEqual(readdirSync(cwd), ['template']);
  });
}

test('the intro banner shows the package version', t => {
  const { stdout } = run(t, 'example');
  assert.equal(stripAnsi(stdout).match(/Lithent\s+v(\S+)/)?.[1], version);
});

test('--help lists all built-in 2.0 templates including legacy-bridge', t => {
  const { stdout } = run(t, '--help');
  const plain = stripAnsi(stdout);
  for (const name of ['ssr', 'spa', 'widget', 'legacy-bridge', 'agent-app']) {
    assert.ok(
      plain.includes(`--template ${name}`),
      `expected --help to include --template ${name}`
    );
  }
});

