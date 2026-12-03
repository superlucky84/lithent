import { CodeBlock } from '@/components/CodeBlock';
import { navigateTo } from '@/store';
import basicRouter from '../../../createLithent/basic/src/router.ts?raw';
import basicEntry from '../../../createLithent/basic/src/index.tsx?raw';
import basicRoot from '../../../createLithent/basic/src/root.tsx?raw';
import categoryPage from '../../../createLithent/basic/src/routes/$category.tsx?raw';

type Language = 'en' | 'ko';

const copy = {
  en: {
    title: 'Router',
    intro:
      '@lithent/router adds nested routes, data loaders, error views and code splitting to Lithent. It follows React Router 8: the same route objects, route module exports and component names, so its guides mostly carry over. It works on both cores and with server rendering. The create-lithent templates use it: basic in data mode, express in framework mode.',
    modes: 'Two ways to list routes',
    modesText:
      'Data mode, on this page, lists the routes as objects and needs no build plugin. Framework mode takes them from src/routes.ts or from file names, through a Vite plugin. The pages are the same in both.',
    filesLink: 'Routes from files →',
    install: 'Install',
    define: 'Data mode: the routes',
    defineText:
      "The basic template's router. Each page is a route module loaded on demand, in its own chunk. The ids are the ones framework mode would give the same files, so the template can switch with three comment changes.",
    draw: 'Drawing the router',
    drawText:
      'RouterProvider draws the matched routes. router.ready() resolves once the first page module has loaded, so the first frame already has the page.',
    module: 'Route modules',
    moduleText:
      'A route module exports a default component and, when it needs data, a loader. The loader runs before the page is drawn, with the params and a Request whose signal aborts when the navigation is replaced. The component gets loaderData, params and matches as props. RouteProps<typeof loader> types loaderData from the loader.',
    moduleNotes: [
      'Throw data(null, { status: 404 }) to show the nearest ErrorBoundary as a 404; return or throw redirect("/path") to move elsewhere.',
      'The page instance stays when only its params change (React Router keeps it too). State that belongs to one address lives in a child keyed by it, as RecipeList below.',
      'A loader that failed leaves its route without data; the next navigation under that route runs it again.',
    ],
    root: 'The root: Layout and ErrorBoundary',
    rootText:
      'ErrorBoundary draws errors from loaders and errors thrown while the route renders, for its route and the routes below it that have none. An address with no route is a 404 on the root. The root may also export Layout, as in React Router: the component, the error view and the loading fallback are drawn inside it, so the header stays when an error view replaces the page.',
    reading: 'Links and reading the router',
    readingText:
      'Link renders a real <a href> and navigates without reloading for a plain left click. NavLink adds isActive and isPending for its class. The read functions have React Router names but are called once in setup and read with .value in render:',
    navigation: 'Navigation',
    navigationText:
      'The page on screen stays until the next one has its data and modules; useNavigation().value.state is "loading" meanwhile. A newer navigation cancels the older one. Going to the address on screen replaces the history entry and runs every loader again. With <ScrollRestoration /> in the layout, new pages start at the top or at their hash, and back and forward return to where you were, after reloads too.',
    cores: 'On lithent-concurrent',
    coresText:
      'On the concurrent core the router builds the new screen with deferRender, so input stays responsive while it is built. Putting the built screen in place is one step on both cores, so a screen of thousands of rows still pauses once; draw such lists in parts or use virtual scrolling. The loading state is always sent at once. Pass priority: "sync" to createBrowserRouter to draw at once, or "deferred" to defer every update.',
    coresAlias:
      'Alias lithent to lithent-concurrent for the whole app, router included. If a package is linked from elsewhere (a monorepo) or the package manager keeps dependencies apart, resolve the core from the app root, or the router may get the base core:',
    differences: 'Differences from React Router',
    diff: [
      [
        'Read functions run once.',
        'useParams, useLocation, useNavigation, useMatches, useSearchParams and useRouteLoaderData are called in setup and return { value }, which stays current. Call useNavigate in setup too and keep the function.',
      ],
      [
        'No useLoaderData or useRouteError.',
        'Lithent components run setup once, and a component mounted later does not know which route it is under when it starts. A function whose answer depends on the nearest route could be wrong there, so the router does not offer one. Route components get loaderData as a prop and error views get error; any other component reads a route by id with useRouteLoaderData("routes/$category").',
      ],
      [
        'One RouterProvider per document.',
        'A component mounted later finds the router through the mounted provider. With one there is one answer; with two the router would have to guess, so mounting a second one throws until the first is unmounted. One app with one router is not affected, and tests can mount and clean up one per test. Two routers that both use the address bar could not share a page anyway. A separate memory router for an unrelated widget on the same page is the case this blocks.',
      ],
      [
        'Same address, replaced.',
        'navigate() to the address on screen replaces the entry, as React Router does for Link; React Router pushes a duplicate for navigate().',
      ],
      [
        'Not yet.',
        'Actions and forms (the submitting state), meta and links exports, <Await> and streaming. There is no Suspense in Lithent.',
      ],
    ],
    next: 'Next: routes from files and src/routes.ts →',
    ssrLink: 'Server rendering →',
  },
  ko: {
    title: '라우터',
    intro:
      '@lithent/router는 Lithent에 중첩 라우트, 데이터 loader, 오류 화면, 코드 분할을 더합니다. React Router 8을 따릅니다 — 라우트 객체, 라우트 모듈 export, 컴포넌트 이름이 같아 React Router 가이드를 대부분 그대로 쓸 수 있습니다. 두 코어와 서버 렌더링에서 동작하며, create-lithent 템플릿이 사용합니다(basic은 data mode, express는 framework mode).',
    modes: '라우트를 적는 두 방법',
    modesText:
      '이 페이지의 data mode는 라우트를 객체로 적고 빌드 플러그인이 필요 없습니다. framework mode는 Vite 플러그인으로 src/routes.ts나 파일 이름에서 라우트를 가져옵니다. 페이지 코드는 둘이 같습니다.',
    filesLink: '파일로 라우트 정하기 →',
    install: '설치',
    define: 'Data mode: 라우트',
    defineText:
      'basic 템플릿의 라우터입니다. 페이지마다 라우트 모듈을 처음 방문할 때 별도 chunk로 불러옵니다. id는 framework mode가 같은 파일에 주는 id와 같아서, 템플릿은 주석 세 곳만 바꿔 framework mode로 바꿀 수 있습니다.',
    draw: '라우터 그리기',
    drawText:
      'RouterProvider가 매치된 라우트를 그립니다. router.ready()는 첫 페이지 모듈을 받으면 끝나므로 첫 화면부터 페이지가 그려집니다.',
    module: '라우트 모듈',
    moduleText:
      '라우트 모듈은 기본 export로 컴포넌트를, 데이터가 필요하면 loader를 export합니다. loader는 페이지를 그리기 전에 params와 Request를 받아 실행되고, Request의 signal은 다른 이동이 이 이동을 대신하면 중단됩니다. 컴포넌트는 props로 loaderData, params, matches를 받습니다. RouteProps<typeof loader>가 loaderData의 타입을 loader에서 가져옵니다.',
    moduleNotes: [
      'throw data(null, { status: 404 })이면 가장 가까운 ErrorBoundary가 404로 그려지고, redirect("/path")를 반환하거나 던지면 다른 주소로 갑니다.',
      'params만 바뀌면 페이지 인스턴스는 유지됩니다(React Router도 같습니다). 주소마다 처음부터 시작할 상태는 아래 RecipeList처럼 주소로 key를 단 자식에 둡니다.',
      'loader가 실패한 라우트는 데이터가 없고, 그 라우트 아래로 다시 이동하면 loader를 다시 실행합니다.',
    ],
    root: '루트: Layout과 ErrorBoundary',
    rootText:
      'ErrorBoundary는 loader의 오류와 라우트를 그리다 난 오류를 그 라우트와, 오류 화면이 없는 아래 라우트에 대해 그립니다. 맞는 라우트가 없는 주소는 루트의 404입니다. 루트는 React Router처럼 Layout도 export할 수 있습니다. 컴포넌트·오류 화면·로딩 화면이 그 안에 그려져서, 오류 화면이 페이지를 대신해도 헤더는 남습니다.',
    reading: '링크와 라우터 읽기',
    readingText:
      'Link는 진짜 <a href>를 그리고 일반 왼쪽 클릭이면 새로고침 없이 이동합니다. NavLink는 class에 isActive와 isPending을 줍니다. 읽기 함수는 React Router와 이름이 같지만 setup에서 한 번 부르고 render에서 .value로 읽습니다:',
    navigation: '이동',
    navigationText:
      '다음 페이지의 데이터와 모듈이 준비될 때까지 지금 페이지가 남고, 그동안 useNavigation().value.state는 "loading"입니다. 새 이동은 이전 이동을 취소합니다. 지금 주소로 다시 가면 기록을 바꾸고(replace) loader를 모두 다시 실행합니다. 레이아웃에 <ScrollRestoration />을 두면 새 페이지는 맨 위나 hash 위치에서 시작하고, 뒤로·앞으로는 있던 위치로 돌아갑니다(새로고침 뒤에도).',
    cores: 'lithent-concurrent에서',
    coresText:
      'concurrent 코어에서는 새 화면을 deferRender로 그려서 그리는 동안에도 입력이 막히지 않습니다. 다 그린 화면을 붙이는 단계는 두 코어 모두 한 번에 하므로, 행이 수천 개인 화면은 그때 한 번 멈춥니다. 그런 목록은 나눠 그리거나 가상 스크롤을 쓰세요. loading 상태는 늘 바로 알립니다. createBrowserRouter에 priority: "sync"를 주면 바로 그리고, "deferred"를 주면 모든 갱신을 미룹니다.',
    coresAlias:
      '앱 전체에서 lithent를 lithent-concurrent로 alias하세요(라우터 포함). 패키지를 다른 곳에서 링크하거나(모노레포) 패키지 관리자가 의존성을 따로 두면, 앱 루트에서 코어를 찾게 해야 라우터가 기본 코어를 받지 않습니다:',
    differences: 'React Router와 다른 점',
    diff: [
      [
        '읽기 함수는 한 번 부릅니다.',
        'useParams, useLocation, useNavigation, useMatches, useSearchParams, useRouteLoaderData는 setup에서 부르고 { value }를 돌려주며, value는 늘 최신입니다. useNavigate도 setup에서 불러 함수를 보관합니다.',
      ],
      [
        'useLoaderData와 useRouteError가 없습니다.',
        'Lithent 컴포넌트는 setup이 한 번 돌고, 나중에 마운트된 컴포넌트는 시작할 때 자기가 어느 라우트 아래인지 모릅니다. 가장 가까운 라우트에 따라 답이 달라지는 함수는 그때 틀릴 수 있어서 두지 않습니다. 라우트 컴포넌트는 props로 loaderData를, 오류 화면은 error를 받고, 다른 컴포넌트는 useRouteLoaderData("routes/$category")처럼 id로 라우트를 읽습니다.',
      ],
      [
        '문서당 RouterProvider는 하나입니다.',
        '나중에 마운트된 컴포넌트는 마운트된 provider로 라우터를 찾습니다. 하나면 답이 하나지만 둘이면 추측해야 하므로, 앞의 것을 정리하기 전에 두 번째를 마운트하면 오류를 냅니다. 앱 하나에 라우터 하나인 구조는 영향이 없고, 테스트마다 마운트·정리하는 것도 됩니다. 주소창을 쓰는 라우터 둘은 원래 한 페이지에 함께 쓸 수 없습니다. 막히는 경우는 같은 페이지의 다른 위젯이 따로 메모리 라우터를 쓰는 경우입니다.',
      ],
      [
        '같은 주소는 replace입니다.',
        'navigate()로 지금 주소에 가면 기록을 바꿉니다. React Router는 Link만 이렇게 하고 navigate()는 같은 기록을 하나 더 쌓습니다.',
      ],
      [
        '아직 없는 것.',
        'action과 form(submitting 상태), meta·links export, <Await>와 스트리밍. Lithent에는 Suspense가 없습니다.',
      ],
    ],
    next: '다음: 파일과 src/routes.ts로 라우트 정하기 →',
    ssrLink: '서버 렌더링 →',
  },
};

export const GuideLink = ({ path, label }: { path: string; label: string }) => (
  <a
    href={`#${path}`}
    onClick={(event: Event) => {
      event.preventDefault();
      navigateTo(path);
    }}
  >
    {label}
  </a>
);

export const guideClass =
  'prose prose-lg dark:prose-invert max-w-none space-y-6 text-gray-700 dark:text-gray-300 [&_h1]:text-3xl [&_h1]:font-semibold [&_h2]:text-2xl [&_h2]:font-medium [&_h2]:mt-10 [&_a]:text-[#42b883] [&_ul]:list-disc [&_ul]:pl-6';

export const RouterGuide = ({ language }: { language: Language }) => {
  const t = copy[language];
  return (
    <div class={guideClass}>
      <h1>{t.title}</h1>
      <p>{t.intro}</p>
      <h2>{t.modes}</h2>
      <p>
        {t.modesText}{' '}
        <GuideLink path="/guide/router-files" label={t.filesLink} />
      </p>
      <h2>{t.install}</h2>
      <CodeBlock language="bash" code="npm install @lithent/router lithent" />
      <h2>{t.define}</h2>
      <p>{t.defineText}</p>
      <CodeBlock language="typescript" code={basicRouter} />
      <h2>{t.draw}</h2>
      <p>{t.drawText}</p>
      <CodeBlock language="tsx" code={basicEntry} />
      <h2>{t.module}</h2>
      <p>{t.moduleText}</p>
      <ul>
        {t.moduleNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock language="tsx" code={categoryPage} />
      <h2>{t.root}</h2>
      <p>{t.rootText}</p>
      <CodeBlock language="tsx" code={basicRoot} />
      <h2>{t.reading}</h2>
      <p>{t.readingText}</p>
      <CodeBlock
        language="tsx"
        code={`const Status = mount(() => {
  const navigation = useNavigation(); // { value }, current from the first render
  const params = useParams();
  const category = useRouteLoaderData<typeof loader>('routes/$category');
  const navigate = useNavigate();

  return () => (
    <p aria-busy={navigation.value.state === 'loading'}>
      {params.value.category}: {category.value?.recipes.length}
      <button onClick={() => navigate('/')}>Home</button>
    </p>
  );
});`}
      />
      <h2>{t.navigation}</h2>
      <p>{t.navigationText}</p>
      <h2>{t.cores}</h2>
      <p>{t.coresText}</p>
      <p>{t.coresAlias}</p>
      <CodeBlock
        language="typescript"
        code={`// vite.config.ts
resolve: {
  alias: [{
    find: /^lithent$/,
    replacement: 'lithent-concurrent',
    customResolver(source, _importer, options) {
      // Look it up from the app, not from the importing package.
      return this.resolve(source, resolve(import.meta.dirname, 'package.json'), {
        ...options,
        skipSelf: true,
      });
    },
  }],
},`}
      />
      <h2>{t.differences}</h2>
      <ul>
        {t.diff.map(([head, body]) => (
          <li>
            <strong>{head}</strong> {body}
          </li>
        ))}
      </ul>
      <p>
        <GuideLink path="/guide/router-files" label={t.next} />
      </p>
      <p>
        <GuideLink path="/guide/router-ssr" label={t.ssrLink} />
      </p>
    </div>
  );
};

export const Router = () => <RouterGuide language="en" />;
