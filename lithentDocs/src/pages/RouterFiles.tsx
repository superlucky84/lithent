import { CodeBlock } from '@/components/CodeBlock';
import expressRoutes from '../../../createLithent/express/src/routes.ts?raw';
import featureRoutes from '../../../packages/router/examples/feature-routes.ts?raw';
import { GuideLink, guideClass } from './Router';

type Language = 'en' | 'ko';

const table: [string, string, { en: string; ko: string }][] = [
  ['_index.tsx', '/', { en: 'The index page', ko: '인덱스 페이지' }],
  ['about.tsx', '/about', { en: '', ko: '' }],
  [
    '$category.tsx',
    '/:category',
    { en: '$name is a param', ko: '$name은 param' },
  ],
  [
    'concerts.tsx',
    '/concerts',
    {
      en: 'Layout of the concerts.* files (draws <Outlet />)',
      ko: 'concerts.* 파일의 레이아웃(<Outlet />을 그림)',
    },
  ],
  [
    'concerts._index.tsx',
    '/concerts',
    { en: 'The index inside that layout', ko: '그 레이아웃 안의 인덱스' },
  ],
  [
    'concerts.$city.tsx',
    '/concerts/:city',
    { en: '. nests inside the file before it', ko: '.은 앞 파일 안에 중첩' },
  ],
  [
    '$category_.$recipe.tsx',
    '/:category/:recipe',
    {
      en: 'A _ after a segment keeps it out of that layout',
      ko: '세그먼트 끝의 _는 그 레이아웃 밖',
    },
  ],
  [
    '_auth.tsx',
    '—',
    { en: '_name: a layout without a path', ko: '_name: 경로 없는 레이아웃' },
  ],
  ['_auth.login.tsx', '/login', { en: 'Inside _auth', ko: '_auth 안' }],
  [
    '($lang).about.tsx',
    '/:lang?/about',
    { en: '(…) is optional', ko: '(…)는 선택' },
  ],
  [
    'files.$.tsx',
    '/files/*',
    { en: '$ alone is a splat', ko: '$만 있으면 splat' },
  ],
  [
    'sitemap[.]xml.tsx',
    '/sitemap.xml',
    { en: '[…] escapes . $ _ (', ko: '[…]는 . $ _ ( 를 글자로' },
  ],
  [
    'blog/route.tsx',
    '/blog',
    {
      en: 'A folder is one route; its other files are not routes',
      ko: '폴더는 라우트 하나, 폴더 안 다른 파일은 라우트 아님',
    },
  ],
];

const copy = {
  en: {
    title: 'Routes from Files',
    intro:
      'Framework mode takes the routes from src/routes.ts, which runs in Node when the app builds and while the dev server runs. It can list routes with helpers, read them from file names with flatRoutes(), use a convention of your own, or mix all three. The page files are the same route modules as in data mode.',
    plugin: 'The Vite plugin',
    pluginText:
      'The plugin runs src/routes.ts, serves the routes as the virtual module virtual:lithent-router/routes, puts every route module in its own chunk and writes lithent-router-manifest.json for the server. In development, editing routes.ts or adding and removing a route file reloads the page. Editing a route module keeps the page: @lithent/lithent-vite updates its components, the plugin its loader and handle, and when the loader, the handle or a file the module imports changes, the loaders of the screen run again. The app directory is src (appDirectory changes it), with src/root.tsx as the root route.',
    types:
      "Reference the virtual module's types once, for example in src/vite-env.d.ts:",
    flat: 'File names: flatRoutes()',
    flatText:
      "The express template's src/routes.ts. flatRoutes() follows React Router's flat routes convention, checked against React Router's own implementation. The hand-written list in the comment gives the same route ids, so switching needs nothing else.",
    rules: 'Naming rules (files in src/routes/)',
    rulesNote:
      'Only .tsx, .ts, .jsx, .js, .md and .mdx files are routes, so styles and data can sit next to pages (React Router also takes other files as routes). ignoredRouteFiles leaves more out, and rootDirectory reads another folder.',
    helpers: 'Listing routes: route, index, layout, prefix',
    helpersText:
      "The helpers have React Router's names and arguments. Paths are relative to the parent route; files are relative to the app directory. A route's id is its file path without the extension unless you give one.",
    own: 'A convention of your own',
    ownText:
      "routes.ts is plain code, so a folder convention takes a few lines. In this example folder depth is nesting, as in TanStack Router; React Router's convention instead nests with dots and makes a folder one route. The function runs in the router's tests.",
    ownUse: 'Use it from routes.ts, alone or with the others:',
    back: '← Router',
    ssr: 'Server rendering →',
  },
  ko: {
    title: '파일로 라우트 정하기',
    intro:
      'framework mode는 src/routes.ts에서 라우트를 가져옵니다. 이 파일은 앱을 빌드할 때와 개발 서버가 도는 동안 Node에서 실행됩니다. 헬퍼로 적거나, flatRoutes()로 파일 이름에서 읽거나, 직접 만든 규칙을 쓰거나, 셋을 섞을 수 있습니다. 페이지 파일은 data mode와 같은 라우트 모듈입니다.',
    plugin: 'Vite 플러그인',
    pluginText:
      '플러그인은 src/routes.ts를 실행해 라우트를 가상 모듈 virtual:lithent-router/routes로 내주고, 라우트 모듈마다 chunk를 나누고, 서버가 읽을 lithent-router-manifest.json을 씁니다. 개발 중에는 routes.ts를 고치거나 라우트 파일을 더하고 지우면 페이지를 새로고침합니다. 라우트 모듈을 고치면 페이지는 그대로 두고, @lithent/lithent-vite가 컴포넌트를, 플러그인이 loader와 handle을 바꾸며, loader·handle이나 그 모듈이 가져오는 파일이 바뀌면 지금 화면의 loader를 다시 실행합니다. 앱 디렉토리는 src이고(appDirectory로 바꿈) 루트 라우트는 src/root.tsx입니다.',
    types:
      '가상 모듈의 타입은 한 번 참조합니다. 예를 들어 src/vite-env.d.ts에서:',
    flat: '파일 이름: flatRoutes()',
    flatText:
      'express 템플릿의 src/routes.ts입니다. flatRoutes()는 React Router의 flat routes 규칙을 따르며, React Router 구현과 같은 결과인지 대조했습니다. 주석의 손으로 적은 목록도 같은 라우트 id를 주므로, 바꿀 때 다른 곳은 손댈 필요가 없습니다.',
    rules: '이름 규칙 (src/routes/ 안의 파일)',
    rulesNote:
      '.tsx, .ts, .jsx, .js, .md, .mdx 파일만 라우트라서 스타일이나 데이터 파일을 페이지 옆에 둘 수 있습니다(React Router는 다른 파일도 라우트로 봅니다). ignoredRouteFiles로 더 뺄 수 있고 rootDirectory로 다른 폴더를 읽습니다.',
    helpers: '라우트 적기: route, index, layout, prefix',
    helpersText:
      '헬퍼는 React Router와 이름·인자가 같습니다. 경로는 부모 라우트 기준, 파일은 앱 디렉토리 기준입니다. id를 주지 않으면 라우트 id는 확장자를 뺀 파일 경로입니다.',
    own: '직접 만든 규칙',
    ownText:
      'routes.ts는 그냥 코드라서 폴더 규칙도 몇 줄이면 됩니다. 이 예제는 TanStack Router처럼 폴더 깊이가 곧 중첩입니다. React Router 규칙은 점(.)으로 중첩하고 폴더 하나를 라우트 하나로 봅니다. 이 함수는 라우터 테스트에서 실행됩니다.',
    ownUse: 'routes.ts에서 혼자 쓰거나 다른 방법과 섞어 씁니다:',
    back: '← 라우터',
    ssr: '서버 렌더링 →',
  },
};

export const RouterFilesGuide = ({ language }: { language: Language }) => {
  const t = copy[language];
  return (
    <div class={guideClass}>
      <h1>{t.title}</h1>
      <p>{t.intro}</p>
      <h2>{t.plugin}</h2>
      <p>{t.pluginText}</p>
      <CodeBlock
        language="typescript"
        code={`// vite.config.js
import lithentVitePlugin from '@lithent/lithent-vite';
import lithentRouter from '@lithent/router/vite';

export default defineConfig({
  plugins: [lithentRouter(), lithentVitePlugin()],
});`}
      />
      <p>{t.types}</p>
      <CodeBlock
        language="typescript"
        code={`/// <reference types="@lithent/router/virtual" />

// src/entry.client.tsx
import routes from 'virtual:lithent-router/routes';`}
      />
      <h2>{t.flat}</h2>
      <p>{t.flatText}</p>
      <CodeBlock language="typescript" code={expressRoutes} />
      <h2>{t.rules}</h2>
      <ul>
        {table.map(([file, url, note]) => (
          <li>
            <code>{file}</code> → <code>{url}</code>
            {note[language] ? ` — ${note[language]}` : ''}
          </li>
        ))}
      </ul>
      <p>{t.rulesNote}</p>
      <CodeBlock
        language="typescript"
        code={`flatRoutes({ ignoredRouteFiles: ['**/*.test.*'], rootDirectory: 'pages' })`}
      />
      <h2>{t.helpers}</h2>
      <p>{t.helpersText}</p>
      <CodeBlock
        language="typescript"
        code={`import { index, layout, prefix, route } from '@lithent/router/routes';
import type { RouteConfig } from '@lithent/router/routes';

export default [
  index('routes/home.tsx'),
  route('about', 'routes/about.tsx'),
  layout('routes/auth-layout.tsx', [route('login', 'routes/login.tsx')]),
  ...prefix('blog', [
    index('routes/blog.tsx'),
    route(':slug', 'routes/post.tsx', { id: 'post' }),
  ]),
] satisfies RouteConfig;`}
      />
      <h2>{t.own}</h2>
      <p>{t.ownText}</p>
      <CodeBlock language="typescript" code={featureRoutes} />
      <p>{t.ownUse}</p>
      <CodeBlock
        language="typescript"
        code={`// src/routes.ts
import { fileURLToPath } from 'node:url';
import { flatRoutes } from '@lithent/router/fs-routes';
import { route } from '@lithent/router/routes';
import { featureRoutes } from './feature-routes';

const app = fileURLToPath(new URL('.', import.meta.url));

export default [
  ...featureRoutes(app),
  ...(await flatRoutes({ rootDirectory: 'pages' })),
  route('legal', 'legal.mdx'),
];`}
      />
      <p>
        <GuideLink path="/guide/router" label={t.back} />
      </p>
      <p>
        <GuideLink path="/guide/router-ssr" label={t.ssr} />
      </p>
    </div>
  );
};

export const RouterFiles = () => <RouterFilesGuide language="en" />;
