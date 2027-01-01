// The `lithent-router` command: `routes` (docs/ax-dx DC-4) and `typegen`.

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveConfig } from 'vite';
import { describeRoutes } from './describe-routes';
import type {
  RouteFileReport,
  RouteReport,
  RoutesReport,
} from './describe-routes';
import { readArguments, runTypegenCli } from './typegen';

const ROUTES_HELP = `Usage: lithent-router routes [address | file] [options]

Show which files make a screen, or which screens use a file, without running
the app.

  lithent-router routes                     every route of the app
  lithent-router routes /tasks/42           the files of a screen, layout first
  lithent-router routes src/data/tasks.ts   the screens that use a file

An address starts with "/" or "http://", so one copied from the browser works.
The routes come from routes.ts when the Vite config has lithentRouter(), and
from the route objects in the code when it does not.
"tests" are the test files that import a file, also through other files. Tests
that open an address in a browser are not among them.

Options:
  --json           Print JSON
  --root <dir>     Project root directory (default: the nearest directory with a
                   Vite config or a package.json, from the current one up)
  --config <file>  Vite config file (default: the one in the project root)
  --app-dir <dir>  Directory of root.tsx & routes.ts (default: from the Vite config)
  -h, --help       Show this help message
`;

const HELP = `Usage: lithent-router <command> [options]

Commands:
  routes [address | file]  Show the files of a screen, or the screens of a file
  typegen                  Generate the +types of the routes

Run "lithent-router <command> --help" for the options of a command.
`;

const list = (values: string[]) => values.join(', ');

const lines = (rows: [string, string[] | undefined][], indent: string) =>
  rows
    .filter(([, values]) => values?.length)
    .map(([name, values]) => `${indent}${name.padEnd(9)} ${list(values!)}`);

const fileLines = (file: RouteFileReport) => [
  `  ${file.file}`,
  ...lines(
    [
      ['provides', file.provides],
      ['tools', file.tools],
      ...(file.toolFiles || []).map(({ file, tools }): [string, string[]] => [
        'tools',
        [`${list(tools)}  (${file})`],
      ]),
      ['types', file.types ? [file.types] : undefined],
      ['tests', file.tests],
    ],
    '    '
  ),
];

const routeTitle = ({ path, index }: RouteReport) =>
  path ? `${path}${index ? ' (index)' : ''}` : '(layout)';

const treeRows = (routes: RouteReport[], depth = 0): string[][] =>
  routes.flatMap(route => {
    const title = '  '.repeat(depth) + routeTitle(route);
    const rows = route.files.map(({ file, provides, tools }, i) => [
      i ? '' : title,
      file,
      [
        ...(provides ? [list(provides)] : []),
        ...(tools ? [`tools: ${list(tools)}`] : []),
      ].join('; '),
    ]);
    return [
      ...(rows.length ? rows : [[title, route.at || '', '']]),
      ...treeRows(route.children || [], depth + 1),
    ];
  });

const table = (rows: string[][]) => {
  const width = [0, 1].map(i => Math.max(...rows.map(row => row[i].length)));
  return rows.map(([a, b, c]) =>
    `${a.padEnd(width[0])}  ${b.padEnd(width[1])}  ${c}`.trimEnd()
  );
};

/** The answer as text for a person. */
export const formatRoutes = (report: RoutesReport): string => {
  const { address, file, routers, tests, gaps } = report;
  const out: string[] = [];
  const block = (...rows: string[]) => {
    if (out.length) out.push('');
    out.push(...rows);
  };

  if (file !== undefined) {
    out.push(file);
    if (!routers.length) block('No import of a route leads to this file.');
    for (const { source, uses } of routers) {
      block(`Screens that use it, from ${source}`);
      for (const { through, paths } of uses!) {
        out.push(`  through ${through}`, ...paths.map(path => `    ${path}`));
      }
    }
    if (tests!.length) block('Tests', ...tests!.map(test => `  ${test}`));
    else block('No test imports it.');
  } else if (address !== undefined) {
    if (!routers.length) out.push(`No route matches ${address}`);
    for (const { source, path, params, routes } of routers) {
      const values = Object.entries(params!).map(
        ([name, value]) => `${name} = ${value}`
      );
      block(
        `${path}${values.length ? `  (${list(values)})` : ''}  from ${source}`
      );
      for (const route of routes!) {
        const at = route.at ? `  ${route.at}` : '';
        block(`${routeTitle(route)}${at}`, ...route.files.flatMap(fileLines));
      }
    }
  } else {
    for (const { source, routes } of routers) {
      block(source, '', ...table(treeRows(routes!)));
    }
    if (report.designSystem) {
      const dsLines: string[] = ['Design system'];
      if (report.designSystem.tokens) {
        const count = Object.keys(report.designSystem.tokens.variables).length;
        dsLines.push(
          `  tokens      ${report.designSystem.tokens.file} (${count} vars)`
        );
      }
      for (const comp of report.designSystem.components) {
        const propNames = Object.keys(comp.props);
        const detail = propNames.length ? `  props: ${list(propNames)}` : '';
        dsLines.push(`  ${comp.name.padEnd(11)} ${comp.file}${detail}`);
      }
      block(...dsLines);
    }
  }

  if (gaps) {
    block(
      'Could not be read, so something may be missing above:',
      ...gaps.map(gap => `  ${gap}`)
    );
  }
  return out.join('\n');
};

const ROOT_FILES = [
  'package.json',
  ...['js', 'mjs', 'ts', 'cjs', 'mts', 'cts'].map(ext => `vite.config.${ext}`),
];
/** The app around a folder: npx finds the command from its `src` too. */
const findRoot = (start: string) => {
  for (let dir = start; ; dir = dirname(dir)) {
    if (ROOT_FILES.some(name => existsSync(join(dir, name)))) return dir;
    if (dir === dirname(dir)) return start;
  }
};

export const runRoutesCli = async (
  argv: string[],
  { log = console.log }: { log?: (message: string) => void } = {}
): Promise<RoutesReport | null> => {
  const args = readArguments(argv, {
    values: ['--root', '--config', '--app-dir'],
    flags: ['--json'],
    positionals: 1,
  });
  if (!args) {
    log(ROUTES_HELP);
    return null;
  }
  const root = resolve(args.values['--root'] || findRoot(process.cwd()));
  const configFile = args.values['--config'];

  // The app's config may print: only the answer goes to stdout.
  const { log: consoleLog, info, debug } = console;
  console.log = console.info = console.debug = console.error;
  let report: RoutesReport;
  try {
    report = await describeRoutes({
      config: await resolveConfig(
        {
          root,
          logLevel: 'error',
          ...(configFile && { configFile: resolve(configFile) }),
        },
        'serve'
      ),
      target: args.positionals[0],
      cwd: process.cwd(),
      appDirectory: args.values['--app-dir'],
    });
  } finally {
    Object.assign(console, { log: consoleLog, info, debug });
  }
  log(args.flags.has('--json') ? JSON.stringify(report) : formatRoutes(report));
  return report;
};

export const runCli = async (
  argv: string[] = process.argv.slice(2),
  io: { log?: (message: string) => void } = {}
): Promise<unknown> => {
  const [command, ...rest] = argv;
  if (command === 'routes') return runRoutesCli(rest, io);
  if (command === 'typegen') return runTypegenCli(argv, io);
  if (command && command !== '-h' && command !== '--help') {
    throw new Error(
      `Unknown command "${command}". Run "lithent-router --help" for usage.`
    );
  }
  (io.log || console.log)(HELP);
  return null;
};
