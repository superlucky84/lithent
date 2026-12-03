// Installs the express template the way a user gets it, from this branch:
// packs lithent, lithent-concurrent, @lithent/lithent-vite (with
// @lithent/hmr-parser) and @lithent/router,
// copies createLithent/express to $MANUAL_DIR/app, points those dependencies
// at the tarballs, runs `npm install` and `npm run build`.
//
//   MANUAL_DIR=/tmp/lithent-router-manual node docs/router/manual-checks/setup.cjs
//
// Build the packages first (`pnpm build`). After publishing, set PUBLISHED=1
// to install @lithent/router and the rest from npm instead (M-8).
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { M, repo } = require('./lib.cjs');

const run = (command, cwd) =>
  execSync(command, { cwd, stdio: 'inherit', env: process.env });
const version = dir =>
  JSON.parse(fs.readFileSync(path.join(repo, dir, 'package.json'), 'utf8'))
    .version;

const app = path.join(M, 'app');
const pack = path.join(M, 'pack');
fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(pack, { recursive: true });

const template = path.join(repo, 'createLithent/express');
for (const entry of fs.readdirSync(template)) {
  if (entry === 'node_modules' || entry === 'dist') continue;
  fs.cpSync(path.join(template, entry), path.join(app, entry), {
    recursive: true,
  });
}

const pkg = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8'));
if (process.env.PUBLISHED) {
  pkg.devDependencies['lithent-concurrent'] =
    `^${version('lithentConcurrent')}`;
} else {
  // `pnpm pack` writes the workspace's own versions into the tarballs.
  const tarball = (dir, name) => {
    run(`pnpm pack --pack-destination ${pack}`, path.join(repo, dir));
    return `file:${path.join(pack, `${name}-${version(dir)}.tgz`)}`;
  };
  pkg.dependencies.lithent = tarball('.', 'lithent');
  pkg.dependencies['@lithent/router'] = tarball(
    'packages/router',
    'lithent-router'
  );
  pkg.devDependencies['@lithent/lithent-vite'] = tarball(
    'packages/lithentVite',
    'lithent-lithent-vite'
  );
  pkg.devDependencies['lithent-concurrent'] = tarball(
    'lithentConcurrent',
    'lithent-concurrent'
  );
  // One lithent for every package that depends on it, and lithent-vite's
  // HMR transform from this branch too.
  pkg.overrides = {
    lithent: '$lithent',
    '@lithent/hmr-parser': tarball('packages/hmrParser', 'lithent-hmr-parser'),
  };
}
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(pkg, null, 2));

run('npm install --no-audit --no-fund', app);
run('npm run build', app);
console.log(`\nInstalled and built: ${app}`);
