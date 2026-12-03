// Shared helpers for the Phase 11 manual-check scripts.
const { spawn } = require('child_process');
// The repository's own Playwright (the e2e tests' devDependency).
const { chromium } = require('@playwright/test');

const os = require('os');
const path = require('path');

/** Where the installed copy and the probes live: outside the repository. */
const M =
  process.env.MANUAL_DIR || path.join(os.tmpdir(), 'lithent-router-manual');
/** The repository these scripts belong to. */
const repo = path.resolve(__dirname, '../../..');

/** Starts `node server.js` in `dir` and waits until it listens. */
function startServer(dir, { port, prod = true, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['server.js'], {
      cwd: dir,
      env: {
        ...process.env,
        PORT: String(port),
        ...(prod ? { NODE_ENV: 'production' } : { NODE_ENV: 'development' }),
        ...env,
      },
    });
    proc.out = '';
    const onData = chunk => {
      proc.out += chunk;
      if (proc.out.includes('Server is running')) resolve(proc);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', code =>
      reject(new Error(`server exited ${code}\n${proc.out}`))
    );
    setTimeout(() => reject(new Error(`server timeout\n${proc.out}`)), 60000);
  });
}

const stopServer = proc =>
  new Promise(resolve => {
    if (!proc || proc.exitCode !== null) return resolve();
    proc.removeAllListeners('exit');
    proc.on('exit', resolve);
    proc.kill('SIGTERM');
  });

const results = [];
const check = (id, name, pass, detail = '') => {
  results.push({ id, name, pass: !!pass, detail });
  console.log(
    `${pass ? 'PASS' : 'FAIL'} ${id} ${name}${detail ? ` — ${detail}` : ''}`
  );
};
const summary = () => {
  const failed = results.filter(r => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
  return results;
};

const wait = ms => new Promise(r => setTimeout(r, ms));

module.exports = {
  M,
  repo,
  chromium,
  startServer,
  stopServer,
  check,
  summary,
  wait,
};
