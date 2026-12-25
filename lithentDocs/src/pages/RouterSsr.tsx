import { CodeBlock } from '@/components/CodeBlock';
import expressRoot from '../../../createLithent/express/src/root.tsx?raw';
import entryServer from '../../../createLithent/express/src/entry.server.tsx?raw';
import entryClient from '../../../createLithent/express/src/entry.client.tsx?raw';
import expressServer from '../../../createLithent/express/server.js?raw';
import { GuideLink, guideClass } from './Router';

type Language = 'en' | 'ko';

const copy = {
  en: {
    title: 'Server Rendering with the Router',
    intro:
      "The server runs the loaders (and actions or middleware) for a request, renders the page to HTML and sends the data with it; the browser hydrates that HTML without running the loaders again. The code on this page is the express template's. The server side of the router speaks the web's Request and Response, so the same entry works behind any server.",
    root: 'The document: root Layout',
    rootText:
      "When the root route draws <html>, put the document in its Layout export. The component and the ErrorBoundary are drawn inside it, so a 404 or an error replaces what is inside <main> while the hydrated document stays. <Meta /> and <Links /> inside <head> render each route's meta and links exports (falling back to the root meta for 404s and errors), <ScrollRestoration /> and <Scripts /> sit at the end of <body>, and useNavigation() shows a loading bar while the next page loads.",
    server: 'Rendering a request',
    serverText:
      'createStaticHandler(routes).query(request) matches the address, runs server middleware and executes loaders (or actions on POST/PUT/PATCH/DELETE, followed by loaders with actionData preserved for hydration). It returns a Response for a redirect, a resource response or a ?_data= JSON request, or a context for StaticRouterProvider. Passing entry and manifest to StaticRouterProvider lets <Scripts /> emit the hydration script, matched modulepreload links and client entry automatically; routeAssets supplies the CSS stylesheets to link in <head>. Read context.statusCode and context.headers after rendering: an error thrown while rendering makes statusCode 500, and headers set by middleware and route headers() (such as Set-Cookie or Cache-Control) live on context.headers.',
    perRequest:
      "Each request gets its own context (and RouterContextProvider for middleware) through props, never a global, so concurrent requests cannot see each other's data.",
    errors: 'Errors on the server',
    errorsText:
      'An error that the app did not throw on purpose is written to the server console, once, with the route and the request, and the page shows "Unexpected Server Error" in production, which is every NODE_ENV but development and test. Pass onError to send it elsewhere instead: createStaticHandler(routes, { onError(error, { request, params, context, source, routeId }) { … } }). What the app throws on purpose, data() or a Response, is an answer: it is not logged, and its status and text reach the ErrorBoundary in production too.',
    mismatchText:
      'If the browser draws something else than the server sent, the console lists the texts and attributes that differ and the elements that are left over, in development. What only the browser knows, such as the time, the window or localStorage, belongs in mountCallback.',
    client: 'Hydrating',
    clientText:
      "createBrowserRouter takes the server's data as hydrationData: the first render runs no loader and matches the server's HTML. The first navigation runs loaders in the browser (or via ?_data= when serverLoaders: true is enabled).",
    scripts: 'Declarative <Scripts /> and CSP nonce',
    scriptsText:
      'Instead of manually splicing serializeHydrationData(), <link rel="modulepreload"> tags and the client entry script into your HTML string, render <Scripts /> at the end of <body> in your root Layout and pass entry, manifest, assetsBase and/or a per-request CSP nonce to <StaticRouterProvider>.',
    scriptsNotes: [
      'On the server, <Scripts /> emits window.__lithentRouterState, matched route <link rel="modulepreload"> tags (from manifest) and the <script type="module" src={entry}> tag — all carrying the CSP nonce.',
      'The nonce passed to <StaticRouterProvider> propagates as the default for both <Scripts /> and <ScrollRestoration /> (and can still be overridden per component).',
      'In the browser, <Scripts /> returns null so Lithent hydration() preserves the server-rendered tags without warnings or re-execution, and tree-shakes to 0B when unused.',
    ],
    actionsMiddleware: 'Server middleware headers, POST actions and SSG',
    actionsMiddlewareText:
      'Forward context.headers onto your HTML Response so headers set by route middleware (such as Set-Cookie or custom headers) reach the browser. Non-GET <Form> submissions work even before JavaScript loads: handler.query(request) runs the matched action and either returns a redirect Response or renders the page with actionData. For fully static HTML + data.json output at build time, enable prerender in lithentRouter().',
    resourcesHeaders: 'Resource routes, reloadDocument and document headers()',
    resourcesHeadersText:
      'A route without a UI component — or a leaf loader/action that returns a non-redirect Response — streams that Response straight back without rendering HTML (for CSV/PDF downloads, webhooks or JSON endpoints). Use data(value, { status, headers }) instead of Response.json() when a UI route needs custom HTTP headers or status codes alongside HTML rendering. Export headers({ loaderHeaders, actionHeaders, parentHeaders, errorHeaders }) on routes to compose document response headers, and pass reloadDocument on <Link> or <Form method="get" | "post"> for native browser requests.',
    cookiesSessions: 'Web Standard cookies and sessions',
    cookiesSessionsText:
      '@lithent/router/server exports runtime-agnostic helpers built on Web Crypto (working in Node 20+, Cloudflare Workers, Bun and Deno): createCookie() for signed JSON cookies with key rotation (secrets: [current, previous]) and __Host-/__Secure-/SameSite validation, createCookieSessionStorage() for signed cookie sessions with one-time session.flash() (4,096B limit), and createMemorySessionStorage() for single-process/dev/test server-memory sessions that store only a random session ID in the cookie.',
    node: 'Node servers: @lithent/router/node',
    nodeText:
      'toRequest(req, res) turns a Node request into a Request (every header, the body, and a signal that aborts if the client leaves), and sendResponse(res, response) sends a Response back (status, each Set-Cookie, a streamed body). They work with Express, Fastify (request.raw, reply.raw), Koa (ctx.req, ctx.res) and node:http. Servers built on Request and Response (Hono, Bun, Deno, Cloudflare Workers) pass their request to render directly. In development the Vite middleware goes first; every other address is a page.',
    back: '← Router',
    files: '← Routes from files',
  },
  ko: {
    title: '라우터와 서버 렌더링',
    intro:
      '서버가 요청의 loader(및 action·middleware)를 실행하고 페이지를 HTML로 그려 데이터와 함께 보내면, 브라우저는 loader를 다시 실행하지 않고 그 HTML을 hydration합니다. 이 페이지의 코드는 express 템플릿의 것입니다. 라우터의 서버 쪽은 웹 표준 Request와 Response만 쓰므로, 같은 entry를 어느 서버 뒤에서도 씁니다.',
    root: '문서: 루트 Layout',
    rootText:
      '루트 라우트가 <html>을 그리면 문서를 Layout export에 둡니다. 컴포넌트와 ErrorBoundary가 그 안에 그려지므로, 404나 오류는 <main> 안만 바꾸고 hydration한 문서는 그대로입니다. <head> 안의 <Meta />와 <Links />가 각 라우트의 meta·links export를 그리고(404나 오류는 루트 meta로 폴백), <body> 끝에는 <ScrollRestoration />과 <Scripts />를 둡니다. useNavigation()으로 다음 페이지를 받는 동안 로딩 막대를 보여 줍니다.',
    server: '요청 그리기',
    serverText:
      'createStaticHandler(routes).query(request)가 주소를 매치하고 서버 middleware와 loader(POST/PUT/PATCH/DELETE 요청이면 action 실행 뒤 loader 실행, actionData는 hydration용으로 보존)를 실행합니다. redirect나 리소스 응답, ?_data= JSON 요청이면 Response를, 아니면 StaticRouterProvider에 줄 context를 돌려줍니다. StaticRouterProvider에 entry와 manifest를 넘기면 <Scripts />가 hydration 스크립트·매치된 modulepreload·클라이언트 엔트리를 자동으로 출력하고, routeAssets는 <head>에 넣을 CSS 스타일시트 목록을 줍니다. context.statusCode와 context.headers는 그린 뒤에 읽으세요 — 그리다가 난 오류는 statusCode를 500으로 바꾸고, middleware와 headers()가 추가한 헤더(Set-Cookie, Cache-Control 등)는 context.headers에 모입니다.',
    perRequest:
      '요청마다 context(및 middleware용 RouterContextProvider)가 전역이 아니라 props로 전달되므로, 동시에 들어온 요청이 서로의 데이터를 볼 수 없습니다.',
    errors: '서버에서 난 오류',
    errorsText:
      '앱이 일부러 던지지 않은 오류는 라우트, 요청과 함께 서버 콘솔에 한 번 남고, 운영에서 페이지에는 "Unexpected Server Error"만 보입니다. NODE_ENV가 development나 test가 아니면 모두 운영입니다. 다른 곳으로 보내려면 onError를 줍니다: createStaticHandler(routes, { onError(error, { request, params, context, source, routeId }) { … } }). data()나 Response처럼 앱이 일부러 던진 것은 오류가 아니라 응답입니다. 로그에 남지 않고, 상태와 글이 운영에서도 ErrorBoundary에 전달됩니다.',
    mismatchText:
      '브라우저가 서버와 다르게 그리면, 개발 중에는 다른 글자와 속성, 남은 요소를 콘솔에 적습니다. 시각, window, localStorage처럼 브라우저만 아는 값은 mountCallback에서 넣으세요.',
    client: 'Hydration',
    clientText:
      'createBrowserRouter가 서버 데이터를 hydrationData로 받으면 첫 render에서 loader를 실행하지 않고 서버 HTML과 같게 그립니다. 첫 이동부터 브라우저에서 loader를 실행합니다(serverLoaders: true를 켜면 ?_data=로 서버 호출).',
    scripts: '선언적 <Scripts />와 CSP nonce',
    scriptsText:
      'serializeHydrationData(), <link rel="modulepreload">, 클라이언트 엔트리 스크립트를 HTML 문자열에 직접 이어 붙이는 대신, 루트 Layout의 <body> 끝에 <Scripts />를 두고 <StaticRouterProvider>에 entry, manifest, assetsBase, 요청별 CSP nonce를 넘길 수 있습니다.',
    scriptsNotes: [
      '서버에서 <Scripts />는 window.__lithentRouterState, manifest 기반 매치 라우트 <link rel="modulepreload">, <script type="module" src={entry}>를 모두 CSP nonce와 함께 출력합니다.',
      '<StaticRouterProvider>에 전달한 nonce는 <Scripts />와 <ScrollRestoration /> 양쪽의 기본값으로 전파되며, 각 컴포넌트 prop으로 개별 덮어쓰기도 가능합니다.',
      '브라우저에서 <Scripts />는 null을 반환하므로 Lithent hydration()이 경고나 재실행 없이 서버가 그린 스크립트 태그를 유지합니다. 사용하지 않으면 0B로 tree-shake됩니다.',
    ],
    actionsMiddleware: '서버 middleware 헤더, SSR POST action, SSG',
    actionsMiddlewareText:
      '라우트 middleware가 설정한 헤더(Set-Cookie 등)가 브라우저에 전달되도록 HTML Response에 context.headers를 복사해 넘기세요. 비-GET <Form> 제출은 JavaScript가 로드되기 전에도 동작합니다 — handler.query(request)가 매치된 action을 실행해 redirect Response를 돌려주거나 actionData가 담긴 HTML을 그립니다. 빌드 시점에 정적 HTML과 data.json을 미리 만들려면 lithentRouter()의 prerender 옵션을 쓰세요.',
    resourcesHeaders: '리소스 라우트, reloadDocument, 문서 headers()',
    resourcesHeadersText:
      'UI 컴포넌트가 없는 라우트나 리프 loader/action이 비리다이렉트 Response를 직접 반환하면 HTML 렌더링 없이 그 Response 스트림을 그대로 전달합니다(CSV/PDF 다운로드, 웹훅, JSON 엔드포인트). HTML을 그리는 페이지에서 커스텀 상태 코드나 헤더를 붙이려면 Response.json() 대신 data(value, { status, headers })를 사용하세요. 라우트의 headers({ loaderHeaders, actionHeaders, parentHeaders, errorHeaders })로 문서 응답 헤더를 조합할 수 있으며, 파일 다운로드나 네이티브 요청에는 <Link reloadDocument> 또는 <Form method="get" | "post" reloadDocument>를 씁니다.',
    cookiesSessions: '웹 표준 쿠키와 세션',
    cookiesSessionsText:
      '@lithent/router/server는 Web Crypto 기반 런타임 비의존 헬퍼를 제공합니다(Node 20+, Cloudflare Workers, Bun, Deno 지원). createCookie()는 키 교체(secrets: [current, previous])와 __Host-/__Secure-/SameSite 검증을 갖춘 서명 JSON 쿠키를, createCookieSessionStorage()는 일회성 session.flash()가 있는 서명 쿠키 세션(4,096B 상한)을, createMemorySessionStorage()는 쿠키에 랜덤 ID만 저장하고 본문은 단일 프로세스 서버 메모리에 두는 개발·테스트용 메모리 세션을 제공합니다.',
    node: 'Node 서버: @lithent/router/node',
    nodeText:
      'toRequest(req, res)는 Node 요청을 Request로 바꾸고(모든 header, body, 클라이언트가 떠나면 중단되는 signal), sendResponse(res, response)는 Response를 돌려보냅니다(status, Set-Cookie 하나씩, 스트림 body). Express, Fastify(request.raw, reply.raw), Koa(ctx.req, ctx.res), node:http에서 씁니다. Request와 Response를 쓰는 서버(Hono, Bun, Deno, Cloudflare Workers)는 받은 request를 바로 render에 넘깁니다. 개발 중에는 Vite 미들웨어를 먼저 걸고 나머지 주소는 모두 페이지로 처리합니다.',
    back: '← 라우터',
    files: '← 파일로 라우트 정하기',
  },
};

export const RouterSsrGuide = ({ language }: { language: Language }) => {
  const t = copy[language];
  return (
    <div class={guideClass}>
      <h1>{t.title}</h1>
      <p>{t.intro}</p>
      <h2>{t.root}</h2>
      <p>{t.rootText}</p>
      <CodeBlock language="tsx" code={expressRoot} />
      <h2>{t.server}</h2>
      <p>{t.serverText}</p>
      <p>{t.perRequest}</p>
      <CodeBlock language="tsx" code={entryServer} />
      <h2>{t.errors}</h2>
      <p>{t.errorsText}</p>
      <h2>{t.client}</h2>
      <p>{t.clientText}</p>
      <CodeBlock language="tsx" code={entryClient} />
      <p>{t.mismatchText}</p>
      <h2>{t.scripts}</h2>
      <p>{t.scriptsText}</p>
      <ul>
        {t.scriptsNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`// root.tsx Layout
export const Layout = mount((_renew, _props, children) => () => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <Meta />
      <Links />
    </head>
    <body>
      {children}
      <ScrollRestoration />
      <Scripts />
    </body>
  </html>
));

// entry.server.tsx
const html = renderToString(
  <StaticRouterProvider
    context={context}
    entry="/assets/entry.client.js"
    manifest={manifest}
    nonce={cspNonce}
  />
);
const headers = new Headers(context.headers);
headers.set('content-type', 'text/html');
return new Response('<!doctype html>' + html, {
  status: context.statusCode,
  headers,
});`}
      />
      <h2>{t.actionsMiddleware}</h2>
      <p>{t.actionsMiddlewareText}</p>
      <h2>{t.resourcesHeaders}</h2>
      <p>{t.resourcesHeadersText}</p>
      <CodeBlock
        language="tsx"
        code={`// Resource route (no default component): streams CSV directly
export async function loader({ params }: Route.LoaderArgs) {
  return new Response(\`id,name\\n1,\${params.slug}\\n\`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="report.csv"',
    },
  });
}

// Document route headers()
export function headers({ parentHeaders, loaderHeaders }: Route.HeadersArgs) {
  const out = new Headers(parentHeaders);
  const cc = loaderHeaders.get('Cache-Control');
  if (cc) out.set('Cache-Control', cc);
  return out;
}

// Native download link or form
// <Link to="/report/q4" reloadDocument>Download CSV</Link>`}
      />
      <h2>{t.cookiesSessions}</h2>
      <p>{t.cookiesSessionsText}</p>
      <CodeBlock
        language="ts"
        code={`import {
  createCookie,
  createCookieSessionStorage,
  createMemorySessionStorage,
} from '@lithent/router/server';

const sessionCookie = createCookie('__Host-session', {
  secure: true,
  httpOnly: true,
  secrets: [process.env.SESSION_SECRET!],
  maxAge: 3600,
});

const cookieSession = createCookieSessionStorage({ cookie: sessionCookie });

// Single-process / dev / test memory storage (only session ID in cookie)
const memorySession = createMemorySessionStorage({
  cookie: { name: 'sid', secrets: [process.env.SESSION_SECRET!], maxAge: 3600 },
  maxEntries: 1000,
});`}
      />
      <h2>{t.node}</h2>
      <p>{t.nodeText}</p>
      <CodeBlock language="javascript" code={expressServer} />
      <p>
        <GuideLink path="/guide/router" label={t.back} />
      </p>
      <p>
        <GuideLink path="/guide/router-files" label={t.files} />
      </p>
    </div>
  );
};

export const RouterSsr = () => <RouterSsrGuide language="en" />;
