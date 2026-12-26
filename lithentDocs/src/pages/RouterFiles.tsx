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
      'The plugin runs src/routes.ts, serves the routes as the virtual module virtual:lithent-router/routes, puts every route module in its own chunk and writes lithent-router-manifest.json for the server. It also aligns Vite ssr.noExternal and Vitest test.server.deps.inline so lithent-concurrent aliases share one core. In development, editing routes.ts or adding and removing a route file reloads the page. Editing a route module keeps the page: @lithent/lithent-vite updates its components, the plugin hot-replaces its loader, action, clientLoader, clientAction, validateSearch, shouldRevalidate, clientMiddleware, meta, links, HydrateFallback and handle, and re-runs active loaders when data exports or their imports change. The app directory is src (appDirectory changes it), with src/root.tsx as the root route.',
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
    serverLoaders: 'Server-only loaders, actions, middleware and headers',
    serverLoadersText:
      'Pass serverLoaders: true to lithentRouter() (opt-in; defaults to false) to strip server loader, action, middleware, headers and their server-only imports from client route chunks at build time while preserving HydrateFallback.',
    serverLoadersNotes: [
      'Client navigations batch matched server loaders into a single ?_data= GET request, and server actions submit via ?_data= POST/PUT/PATCH/DELETE — both answered automatically by createStaticHandler().query(request).',
      'Export clientLoader({ params, request, serverLoader, search }) (with optional clientLoader.hydrate = true) and clientAction({ params, request, serverAction }) for browser-side caching, optimistic updates or calling the server handler.',
      'Server middleware runs on document requests and on ?_data= requests when a matched route has a server loader or action; use clientMiddleware for purely client-side guards.',
      'Name a file that must stay on the server *.server.ts, or put it in a folder named .server, as in React Router. When browser code imports one, the dev server shows an error and the build fails, with the way from the route to the file. Write import type for its types, and keep such files out of the routes folder: a route file cannot have the name.',
    ],
    typegen: 'Route type generation (+types) and typed href()',
    typegenText:
      'The plugin automatically generates per-route type definitions under .lithent-router/types/<route-dir>/+types/<file>.d.ts and a route pattern registry (+register.d.ts) on dev start, route add/remove/rename and build (pass typegen: false to disable, or typegen: { outDir } to customize). Add rootDirs to tsconfig.json and .lithent-router to .gitignore, then import Route directly in each route module — with 0B runtime overhead.',
    typegenNote:
      'Generated namespaces include Route.LoaderArgs, ClientLoaderArgs, ActionArgs, ClientActionArgs, MiddlewareArgs, ClientMiddlewareArgs, HeadersArgs, ShouldRevalidateFunctionArgs, ComponentProps, ErrorBoundaryProps and MetaArgs with typed params, search, loaderData, actionData and parent matches. +register.d.ts also augments href() so route patterns and required params are type-checked, while safely encoding dynamic and splat segments and rejecting "." / ".." traversal. For CI typechecking without starting Vite, run npx lithent-router typegen.',
    structure: 'The files behind a screen',
    structureText:
      'lithent-router routes answers two questions from the source files, for you and for an AI agent. An address gives the files of that screen from the layout to the page, with what the route takes from each one, the agent tools that it and its components register, its +types file and the tests that import it. A file gives every screen that uses it, also through other files: what to check after a change. Without either it shows every route.',
    structureNotes: [
      '--json prints the same answer as JSON. With agentMcp on, @lithent/lithent-vite gives it to AI agents as the tool lithent_get_routes.',
      'It works with routes.ts and with route objects that the app gives to createBrowserRouter() itself. Those must be written out in the code: an array that a function call makes, or that your code changes anywhere, stops the command with its file and line.',
      'Your code does not run, only the Vite config and routes.ts. Imports are found with resolve.alias and resolve.tsconfigPaths of the Vite config, not with names that only a plugin knows. When an import could not be followed, the answer says so with the line.',
    ],
    size: 'A size limit for every screen',
    sizeText:
      'One heavy import can double what the browser loads for a page. screenSize() adds up the JavaScript and CSS of every screen in each vite build: the start of the app, the layouts, the page and what they import, compressed with Brotli. It works with routes.ts and with route objects.',
    sizeOver:
      'When a screen is over the limit, the build stops before it writes a file. It says what is heavy and which import brings it in.',
    sizeNotes: [
      'To choose a limit, start with screenSize(): without max the build prints the size of every screen and does not stop.',
      "screens gives one screen its own limit: screens: { '/editor/:id': '120 kB' }. Write the address as lithent-router routes shows it. An address that is no screen is an error, so a limit does not stay behind when a route is renamed.",
      '1 kB is 1,000 bytes, as in the output of Vite. A number is taken as bytes.',
      'Not counted: code that an open screen loads with import(), web workers, a stylesheet that links loads by its URL, images, fonts, files in public, and what @vitejs/plugin-legacy adds for old browsers.',
      'An import that the build leaves out (external, or a URL of another site) has no size here. The build names it under the sizes.',
      'Give it only to the build of the app. A build that shares the config but starts no router, such as one of Storybook, stops, as it has no screen to measure.',
    ],
    prerender: 'Static prerendering (SSG)',
    prerenderText:
      'Pass prerender to lithentRouter() to emit static <path>/index.html (with serialized window.__lithentRouterState hydration data) and <path>/index.data.json files during production builds. Use prerender: true for every static route, an explicit path array, an async function returning paths, or a PrerenderOptions object. You can also call prerenderRoutes() and collectStaticPaths() programmatically from @lithent/router/vite.',
    back: '← Router',
    ssr: 'Server rendering →',
  },
  ko: {
    title: '파일로 라우트 정하기',
    intro:
      'framework mode는 src/routes.ts에서 라우트를 가져옵니다. 이 파일은 앱을 빌드할 때와 개발 서버가 도는 동안 Node에서 실행됩니다. 헬퍼로 적거나, flatRoutes()로 파일 이름에서 읽거나, 직접 만든 규칙을 쓰거나, 셋을 섞을 수 있습니다. 페이지 파일은 data mode와 같은 라우트 모듈입니다.',
    plugin: 'Vite 플러그인',
    pluginText:
      '플러그인은 src/routes.ts를 실행해 라우트를 가상 모듈 virtual:lithent-router/routes로 내주고, 라우트 모듈마다 chunk를 나누고, 서버가 읽을 lithent-router-manifest.json을 씁니다. 또한 Vite ssr.noExternal과 Vitest test.server.deps.inline을 맞춰 lithent-concurrent alias가 한 코어를 공유하도록 합니다. 개발 중에는 routes.ts를 고치거나 라우트 파일을 더하고 지우면 페이지를 새로고침합니다. 라우트 모듈을 고치면 페이지는 그대로 두고, @lithent/lithent-vite가 컴포넌트를, 플러그인이 loader·action·clientLoader·clientAction·validateSearch·shouldRevalidate·clientMiddleware·meta·links·HydrateFallback·handle을 핫 리플레이스하며, 데이터 export나 그 모듈이 가져오는 파일이 바뀌면 지금 화면의 loader를 다시 실행합니다. 앱 디렉토리는 src이고(appDirectory로 바꿈) 루트 라우트는 src/root.tsx입니다.',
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
    serverLoaders: '서버 전용 loader, action, middleware, headers',
    serverLoadersText:
      'lithentRouter({ serverLoaders: true })를 켜면(선택 기능, 기본값 false) 빌드 시 클라이언트 라우트 청크에서 서버 loader, action, middleware, headers와 서버 전용 import를 AST 단계에서 제거하고 HydrateFallback은 보존합니다.',
    serverLoadersNotes: [
      '클라이언트 이동 시 매치된 서버 loader들을 단일 ?_data= GET 요청으로 묶어 호출하고, 서버 action은 ?_data= POST/PUT/PATCH/DELETE로 제출합니다. 둘 다 createStaticHandler().query(request)가 자동으로 응답합니다.',
      '브라우저 캐싱이나 낙관적 업데이트, 서버 핸들러 호출이 필요하면 clientLoader({ params, request, serverLoader, search })(선택적 clientLoader.hydrate = true)와 clientAction({ params, request, serverAction })을 export합니다.',
      '서버 middleware는 문서 요청과 서버 loader/action이 있는 라우트의 ?_data= 요청에서 실행됩니다. 순수 클라이언트 가드에는 clientMiddleware를 쓰세요.',
      '서버에만 있어야 하는 파일은 React Router처럼 이름을 *.server.ts로 짓거나 .server 폴더에 넣으세요. 브라우저 코드가 가져오면 개발 서버는 오류를 띄우고 빌드는 실패하며, 라우트에서 그 파일까지의 길을 보여 줍니다. 타입은 import type으로 가져오세요. 라우트 파일에는 이 이름을 쓸 수 없으니 라우트 폴더 밖에 두세요.',
    ],
    typegen: '라우트 타입 자동 생성 (+types)과 타입 안전한 href()',
    typegenText:
      '플러그인은 개발 서버 시작, 라우트 파일 추가·삭제·이름 변경, 빌드 시 .lithent-router/types/<route-dir>/+types/<file>.d.ts와 경로 레지스트리(+register.d.ts)를 자동으로 생성합니다(typegen: false로 끄거나 typegen: { outDir }로 경로 변경). tsconfig.json에 rootDirs를 설정하고 .gitignore에 .lithent-router를 추가한 뒤 각 라우트 모듈에서 Route를 바로 import하세요 — 런타임 오버헤드는 0B입니다.',
    typegenNote:
      '생성된 네임스페이스는 params, search, loaderData, actionData, 부모 matches 타입이 모두 연결된 Route.LoaderArgs, ClientLoaderArgs, ActionArgs, ClientActionArgs, MiddlewareArgs, ClientMiddlewareArgs, HeadersArgs, ShouldRevalidateFunctionArgs, ComponentProps, ErrorBoundaryProps, MetaArgs를 제공합니다. +register.d.ts는 href()의 경로 패턴과 필수 파라미터까지 타입 검사하며, 동적·splat 세그먼트를 안전하게 인코딩하고 "." / ".." 경로 순회를 거부합니다. Vite 없이 CI에서 타입 검사할 때는 npx lithent-router typegen을 실행합니다.',
    structure: '화면을 만드는 파일 찾기',
    structureText:
      'lithent-router routes는 사람과 AI 에이전트의 두 가지 질문에 소스 파일을 읽어 답합니다. 주소를 주면 레이아웃부터 화면까지의 파일을 보여 줍니다. 파일마다 라우트가 가져다 쓰는 것, 그 파일과 컴포넌트가 등록하는 에이전트 도구, +types 파일, 그 파일을 가져오는 테스트가 함께 나옵니다. 파일을 주면 그 파일을 쓰는 화면을 모두 보여 줍니다. 다른 파일을 거쳐 쓰는 화면도 나오므로, 고친 뒤 무엇을 확인할지 알 수 있습니다. 아무것도 주지 않으면 모든 라우트를 보여 줍니다.',
    structureNotes: [
      '--json은 같은 답을 JSON으로 출력합니다. agentMcp를 켜면 @lithent/lithent-vite가 AI 에이전트에게 lithent_get_routes 도구로 줍니다.',
      'routes.ts를 쓰는 앱과, 라우트 객체를 createBrowserRouter()에 직접 넘기는 앱에서 모두 동작합니다. 라우트 객체는 코드에 그대로 적혀 있어야 합니다. 함수 호출로 만드는 배열이나 코드 어디에서든 바꾸는 배열이 있으면 그 파일과 줄을 말하고 멈춥니다.',
      '앱의 코드는 실행하지 않고, Vite 설정과 routes.ts만 실행합니다. import는 Vite 설정의 resolve.alias와 resolve.tsconfigPaths로 찾고, 플러그인만 아는 이름은 따라가지 않습니다. 따라갈 수 없는 import가 있으면 그 줄을 함께 알려 줍니다.',
    ],
    size: '화면마다 크기 한도',
    sizeText:
      '무거운 import 하나로 브라우저가 화면을 여는 데 받는 양이 두 배가 될 수 있습니다. screenSize()는 vite build를 할 때마다 화면별로 JavaScript와 CSS를 더합니다. 앱의 시작 파일, 레이아웃, 화면, 그리고 이들이 가져오는 코드를 Brotli로 압축한 크기입니다. routes.ts를 쓰는 앱과 라우트 객체를 쓰는 앱에서 모두 동작합니다.',
    sizeOver:
      '한도를 넘는 화면이 있으면 파일을 쓰기 전에 빌드가 멈춥니다. 무엇이 크고 어느 import로 들어왔는지 말해 줍니다.',
    sizeNotes: [
      '한도를 정할 때는 screenSize()로 시작하세요. max가 없으면 빌드를 멈추지 않고 모든 화면의 크기를 보여 줍니다.',
      "한 화면만 한도를 다르게 하려면 screens: { '/editor/:id': '120 kB' }처럼 적습니다. 주소는 lithent-router routes가 보여 주는 그대로 적습니다. 없는 주소를 적으면 오류이므로, 라우트 이름을 바꿨을 때 예전 한도가 남지 않습니다.",
      '1 kB는 Vite의 출력과 같은 1,000바이트입니다. 숫자만 적으면 바이트입니다.',
      '화면이 열린 뒤 import()로 받는 코드, 웹 워커, links가 주소로 불러오는 스타일, 이미지, 글꼴, public 폴더의 파일, @vitejs/plugin-legacy가 옛 브라우저용으로 더하는 파일은 세지 않습니다.',
      '빌드에서 뺀 import(external이나 다른 사이트의 주소)는 크기를 알 수 없습니다. 빌드가 크기 아래에 그 이름을 적습니다.',
      '앱을 만드는 빌드에만 넣으세요. Storybook처럼 설정은 함께 쓰지만 라우터를 시작하지 않는 빌드는 잴 화면이 없어서 멈춥니다.',
    ],
    prerender: '정적 프리렌더링 (SSG)',
    prerenderText:
      'lithentRouter()에 prerender 옵션을 주면 프로덕션 빌드 때 정적 <path>/index.html(직렬화된 window.__lithentRouterState hydration 데이터 포함)과 <path>/index.data.json을 생성합니다. 모든 정적 라우트에는 prerender: true, 동적 경로까지 포함하려면 경로 배열이나 비동기 함수, 또는 PrerenderOptions 객체를 넘기세요. @lithent/router/vite의 prerenderRoutes()와 collectStaticPaths()를 코드에서 직접 호출할 수도 있습니다.',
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
      <h2>{t.serverLoaders}</h2>
      <p>{t.serverLoadersText}</p>
      <ul>
        {t.serverLoadersNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`// vite.config.ts
export default defineConfig({
  plugins: [lithentRouter({ serverLoaders: true }), lithentVitePlugin()],
});

// src/routes/posts.$id.tsx
import { db } from '~/data/db.server'; // never in a browser file

export async function loader({ params }: LoaderFunctionArgs) {
  return db.posts.findUnique(params.id!);
}

export async function clientLoader({ serverLoader }: ClientLoaderFunctionArgs) {
  const cached = readClientCache();
  return cached ?? (await serverLoader());
}
clientLoader.hydrate = true;`}
      />
      <h2>{t.typegen}</h2>
      <p>{t.typegenText}</p>
      <CodeBlock
        language="json"
        code={`// tsconfig.json
{
  "include": ["src/**/*", ".lithent-router/types/**/*"],
  "compilerOptions": {
    "rootDirs": [".", "./.lithent-router/types"]
  }
}`}
      />
      <CodeBlock
        language="tsx"
        code={`// src/routes/$category.$slug.tsx
import { mount } from 'lithent';
import type { Route } from './+types/$category.$slug';

export async function loader({ params, search }: Route.LoaderArgs) {
  return { title: \`\${params.category}/\${params.slug}\` };
}

export function meta({ data, matches }: Route.MetaArgs) {
  return [{ title: \`\${data.title} · \${matches[0].data.siteName}\` }];
}

export default mount<Route.ComponentProps>((_renew, props) => () => (
  <h1>{props.loaderData.title}</h1>
));`}
      />
      <p>{t.typegenNote}</p>
      <CodeBlock
        language="ts"
        code={`import { href } from '@lithent/router';

href('/posts/:slug', { slug: 'a/b' });   // "/posts/a%2Fb"
href('/:lang?/about');                   // "/about"
href('/files/*', { '*': 'a b/c' });      // "/files/a%20b/c"`}
      />
      <CodeBlock
        language="bash"
        code={`npx lithent-router typegen
# optional flags: --root <dir> --app-dir <dir> --out-dir <dir>`}
      />
      <h2>{t.structure}</h2>
      <p>{t.structureText}</p>
      <CodeBlock
        language="bash"
        code={`npx lithent-router routes /tasks/42          # an address
npx lithent-router routes src/data/tasks.ts  # a file
npx lithent-router routes                    # every route`}
      />
      <CodeBlock
        language="bash"
        code={`/tasks/:id  (id = 42)  from src/routes.ts

/
  src/root.tsx
    provides  Component, Layout, ErrorBoundary, meta
    types     .lithent-router/types/src/+types/root.d.ts

/tasks/:id
  src/routes/tasks.$id.tsx
    provides  Component, loader, action, handle, meta
    tools     set_task_status, delete_task
    types     .lithent-router/types/src/routes/+types/tasks.$id.d.ts`}
      />
      <ul>
        {t.structureNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <h2>{t.size}</h2>
      <p>{t.sizeText}</p>
      <CodeBlock
        language="typescript"
        code={`// vite.config.ts
import lithentRouter, { screenSize } from '@lithent/router/vite';

export default defineConfig({
  plugins: [lithentRouter(), screenSize({ max: '45 kB' })],
});`}
      />
      <p>{t.sizeOver}</p>
      <CodeBlock
        language="bash"
        code={`1 of 2 screens over the limit. To open a screen the browser loads this much JavaScript and CSS (Brotli):
  55.25 kB  limit 45.00 kB  /tasks/:id

The largest parts of /tasks/:id, each compressed alone:
  21.78 kB  lodash                    src/routes/tasks.$id.tsx → src/lib/label.ts → lodash
  14.33 kB  @lithent/router           src/routes/tasks.$id.tsx → @lithent/router
   8.17 kB  lithent                   src/routes/tasks.$id.tsx → lithent
   4.63 kB  assets/root-CzUIG3NV.css  from src/main.css
   2.01 kB  src/agent/copilot.ts      src/root.tsx → src/components/CopilotPanel.tsx → src/agent/copilot.ts

Fix: load what a screen does not need at once with import(), or use a smaller package.
If it needs it all, raise \`max\`, or give one screen a limit of its own: screens: { '/tasks/:id': '56 kB' }.`}
      />
      <ul>
        {t.sizeNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <h2>{t.prerender}</h2>
      <p>{t.prerenderText}</p>
      <CodeBlock
        language="typescript"
        code={`// vite.config.ts
export default defineConfig({
  plugins: [
    lithentRouter({
      prerender: async () => ['/', '/about', ...(await getPostSlugs())],
    }),
    lithentVitePlugin(),
  ],
});`}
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
