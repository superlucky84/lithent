// Makes the probe copies the manual checklist asks for: the npm-installed
// express copy plus the changes each check names (a 1s loader delay, a panel
// opened later, NavLinks, a render throw, a header input, a page of rows).
// probe-base uses lithent; probe-conc aliases lithent to lithent-concurrent.
const fs = require('fs');
const { spawnSync } = require('child_process');
const { M } = require('./lib.cjs');

const app = M + '/app';

const edit = (dir, file, pairs) => {
  const path = `${dir}/${file}`;
  let text = fs.readFileSync(path, 'utf8');
  for (const [from, to] of pairs) {
    if (!text.includes(from))
      throw new Error(`${file}: not found: ${from.slice(0, 60)}`);
    text = text.replace(from, () => to);
  }
  fs.writeFileSync(path, text);
};

const make = (name, concurrent) => {
  const dir = `${M}/${name}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  for (const entry of fs.readdirSync(app)) {
    if (['node_modules', 'dist', 'package-lock.json'].includes(entry)) continue;
    fs.cpSync(`${app}/${entry}`, `${dir}/${entry}`, { recursive: true });
  }
  fs.symlinkSync(`${app}/node_modules`, `${dir}/node_modules`);

  // M-1 / M-3: a 1s delay, a log and a thrown error in the category loader;
  // the page counts its setups and opens a panel later (RQ-17).
  edit(dir, 'src/routes/$category.tsx', [
    [
      "import { Link, data } from '@lithent/router';",
      "import { Link, data, useParams, useRouteLoaderData } from '@lithent/router';",
    ],
    [
      'export const loader = async ({ params }: LoaderFunctionArgs) => {',
      `export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  console.log('[probe] category loader', params.category);
  if (new URL(request.url).searchParams.has('boom')) {
    throw new Error('Loader failed on purpose');
  }
  await new Promise(done => setTimeout(done, 1000));`,
    ],
    [
      `const CategoryPage = mount<RouteProps<typeof loader>>(() => props => [
  <RecipeList key={props.loaderData.category.id} {...props.loaderData} />,
]);`,
      `const CategoryPage = mount<RouteProps<typeof loader>>(renew => {
  const w = globalThis as { __categorySetups?: number };
  w.__categorySetups = (w.__categorySetups || 0) + 1;
  let open = false;
  return props => [
    <button
      type="button"
      id="probe-open-panel"
      onClick={() => {
        open = !open;
        renew();
      }}
    >
      Panel
    </button>,
    open ? <Panel /> : null,
    <RecipeList key={props.loaderData.category.id} {...props.loaderData} />,
  ];
});

const Panel = mount(() => {
  const params = useParams();
  const data = useRouteLoaderData<CategoryData>('routes/$category');
  console.log(
    '[probe] panel setup',
    params.value.category,
    data.value && data.value.category.id
  );
  let first = true;
  return () => {
    if (first) {
      first = false;
      console.log(
        '[probe] panel render',
        params.value.category,
        data.value && data.value.category.id
      );
    }
    return (
      <p id="probe-panel">
        {params.value.category}:{data.value && data.value.category.id}
      </p>
    );
  };
});`,
    ],
  ]);

  // M-9: a button that throws in render, and ?crash from the first load.
  edit(dir, 'src/routes/$category_.$recipe.tsx', [
    [
      "import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';",
      "import type {\n  LoaderFunctionArgs,\n  RouteErrorBoundaryProps,\n  RouteProps,\n} from '@lithent/router';",
    ],
    [
      'export const loader = async ({ params }: LoaderFunctionArgs) => {',
      'export const loader = async ({ params, request }: LoaderFunctionArgs) => {',
    ],
    [
      '  return { category, recipe };',
      "  return { category, recipe, crash: new URL(request.url).searchParams.has('crash') };",
    ],
    [
      'const RecipeView = mount<{ category: Category; recipe: Recipe }>(',
      `export const ErrorBoundary = mount<RouteErrorBoundaryProps>(() => () => (
  <p id="recipe-error">This recipe failed to draw.</p>
));

const RecipeView = mount<{ category: Category; recipe: Recipe; crash: boolean }>(`,
    ],
    [
      '    let servings = props.recipe.servings;',
      '    let servings = props.recipe.servings;\n    let crash = props.crash;',
    ],
    [
      '    return ({ category, recipe }) => {',
      `    return ({ category, recipe }) => {
      if (crash) throw new Error('Render failed on purpose');`,
    ],
    [
      '          <div class="mt-8 grid',
      `          <button type="button" id="probe-crash" onClick={() => { crash = true; renew(); }}>
            Crash
          </button>
          <div class="mt-8 grid`,
    ],
  ]);

  // M-2 / M-4: NavLinks, a link to the rows page and an input in the header.
  edit(dir, 'src/components/Header.tsx', [
    [
      "import { Link } from '@lithent/router';",
      "import { Link, NavLink } from '@lithent/router';",
    ],
    [
      '        <span\n',
      `        <nav class="flex gap-3">
          <NavLink to="/pasta">Pasta</NavLink>
          <NavLink to="/soups">Soups</NavLink>
          <Link to="/rows" id="probe-rows">Rows</Link>
          <Link to="/rows-c" id="probe-rows-c">Row components</Link>
          <Link to="/rows?offset=1" id="probe-rows-next">Next rows</Link>
          <Link to="/rows-c?offset=1" id="probe-rows-c-next">Next row components</Link>
        </nav>
        <input
          id="probe-input"
          aria-label="Probe input"
          class="border"
          value={probe}
          onInput={(event: Event) => {
            probe = (event.target as HTMLInputElement).value;
            renew();
          }}
        />
        <input id="probe-uncontrolled" aria-label="Uncontrolled" class="border" />
        <span
`,
    ],
    [
      '  const favorites = favoriteStore(renew);\n',
      "  const favorites = favoriteStore(renew);\n  let probe = '';\n",
    ],
  ]);

  // M-2: room to scroll on every page.
  edit(dir, 'src/root.tsx', [
    [
      '          <div>{children}</div>',
      '          <div>{children}</div>\n          <div id="probe-spacer" style="height: 2400px" />',
    ],
  ]);

  // M-4: a page of thousands of rows.
  fs.writeFileSync(
    `${dir}/src/routes/rows.tsx`,
    `import { mount } from 'lithent';
import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';

// ?offset=1 changes every label: the same route, updated in place.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const offset = Number(new URL(request.url).searchParams.get('offset') || 0);
  return {
    rows: Array.from({ length: 6000 }, (_, i) => ({ id: i, label: 'Row ' + (i + offset) })),
  };
};

export default mount<RouteProps<typeof loader>>(() => props => (
  <table id="rows">
    <tbody>
      {props.loaderData.rows.map(row => (
        <tr key={row.id}>
          <td>{row.id}</td>
          <td><span class="label">{row.label}</span></td>
          <td><em>{row.id % 7}</em></td>
        </tr>
      ))}
    </tbody>
  </table>
));
`
  );

  // M-4: the same rows, one component per row (the unit a scheduler can pause between).
  fs.writeFileSync(
    `${dir}/src/routes/rows-c.tsx`,
    `import { mount } from 'lithent';
import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';

// ?offset=1 changes every label: the same route, updated in place.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const offset = Number(new URL(request.url).searchParams.get('offset') || 0);
  return {
    rows: Array.from({ length: 6000 }, (_, i) => ({ id: i, label: 'Row ' + (i + offset) })),
  };
};

const Row = mount<{ id: number; label: string }>(() => row => (
  <tr>
    <td>{row.id}</td>
    <td><span class="label">{row.label}</span></td>
    <td><em>{row.id % 7}</em></td>
  </tr>
));

export default mount<RouteProps<typeof loader>>(() => props => (
  <table id="rows">
    <tbody>
      {props.loaderData.rows.map(row => (
        <Row key={row.id} id={row.id} label={row.label} />
      ))}
    </tbody>
  </table>
));
`
  );

  if (concurrent) {
    edit(dir, 'vite.config.js', [
      [
        `  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },`,
        `  resolve: {
    alias: [
      {
        find: /^lithent$/,
        replacement: 'lithent-concurrent',
        customResolver(source, _importer, options) {
          return this.resolve(source, resolve(import.meta.dirname, 'package.json'), {
            ...options,
            skipSelf: true,
          });
        },
      },
      { find: '@', replacement: resolve(import.meta.dirname, './src') },
    ],
  },`,
      ],
    ]);
  }

  const build = spawnSync(
    'eslint --fix "./src/**/*.{ts,tsx}"; tsc --noEmit -p . && vite build && vite build --ssr src/entry.server.tsx --outDir dist/server',
    {
      cwd: dir,
      shell: true,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${app}/node_modules/.bin:${process.env.PATH}`,
      },
    }
  );
  fs.writeFileSync(`${M}/${name}-build.log`, build.stdout + build.stderr);
  console.log(name, 'build exit', build.status);
  if (build.status !== 0) process.exitCode = 1;
};

make('probe-base', false);
make('probe-conc', true);
