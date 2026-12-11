#!/usr/bin/env bash
# Downloads React Router's flatRoutes (@react-router/fs-routes) into a work
# directory, with minimatch and a stub for @react-router/dev/routes, so
# harness.mjs can run it. Run outside the repository (npm refuses inside it on
# Node versions other than the one package.json asks for).
# Usage: setup.sh <work dir> [version]
set -euo pipefail
work="$1"
version="${2:-8.5.3}"
mkdir -p "$work" && cd "$work"
npm pack "@react-router/fs-routes@$version" >/dev/null 2>&1
tar xzf "react-router-fs-routes-$version.tgz"
cp package/dist/index.js rr-fs-routes.mjs
npm install --no-save --ignore-scripts minimatch@10.2.5 >/dev/null
mkdir -p node_modules/@react-router/dev
echo '{"name":"@react-router/dev","type":"module","exports":{"./routes":"./routes.js"}}' \
  > node_modules/@react-router/dev/package.json
echo 'export const getAppDirectory = () => globalThis.__reactRouterAppDirectory;' \
  > node_modules/@react-router/dev/routes.js
echo "$work/rr-fs-routes.mjs"
