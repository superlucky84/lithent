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
      "The server runs the loaders for a request, renders the page to HTML and sends the data with it; the browser hydrates that HTML without running the loaders again. The code on this page is the express template's. The server side of the router speaks the web's Request and Response, so the same entry works behind any server.",
    root: 'The document: root Layout',
    rootText:
      'When the root route draws <html>, put the document in its Layout export. The component and the ErrorBoundary are drawn inside it, so a 404 or an error replaces what is inside <main> while the hydrated document stays. handle.title in a route module gives the page title; useNavigation() shows a loading bar while the next page loads.',
    server: 'Rendering a request',
    serverText:
      "createStaticHandler(routes).query(request) matches the address and runs the loaders. It returns a Response for a redirect, or a context for StaticRouterProvider. Read context.statusCode after rendering: an error thrown while rendering makes it 500. serializeHydrationData escapes the data for an inline <script>; in production it hides Error messages. routeAssets lists the modules and stylesheets the matched routes need, from the plugin's manifest.",
    perRequest:
      "Each request gets its own context through props, never a global, so concurrent requests cannot see each other's data.",
    client: 'Hydrating',
    clientText:
      "createBrowserRouter takes the server's data as hydrationData: the first render runs no loader and matches the server's HTML. The first navigation runs loaders in the browser.",
    node: 'Node servers: @lithent/router/node',
    nodeText:
      'toRequest(req, res) turns a Node request into a Request (every header, the body, and a signal that aborts if the client leaves), and sendResponse(res, response) sends a Response back (status, each Set-Cookie, a streamed body). They work with Express, Fastify (request.raw, reply.raw), Koa (ctx.req, ctx.res) and node:http. Servers built on Request and Response (Hono, Bun, Deno, Cloudflare Workers) pass their request to render directly. In development the Vite middleware goes first; every other address is a page.',
    csp: 'With <ScrollRestoration nonce={nonce} /> the inline script that restores the scroll position before hydration carries your CSP nonce.',
    back: '← Router',
    files: '← Routes from files',
  },
  ko: {
    title: '라우터와 서버 렌더링',
    intro:
      '서버가 요청의 loader를 실행하고 페이지를 HTML로 그려 데이터와 함께 보내면, 브라우저는 loader를 다시 실행하지 않고 그 HTML을 hydration합니다. 이 페이지의 코드는 express 템플릿의 것입니다. 라우터의 서버 쪽은 웹 표준 Request와 Response만 쓰므로, 같은 entry를 어느 서버 뒤에서도 씁니다.',
    root: '문서: 루트 Layout',
    rootText:
      '루트 라우트가 <html>을 그리면 문서를 Layout export에 둡니다. 컴포넌트와 ErrorBoundary가 그 안에 그려지므로, 404나 오류는 <main> 안만 바꾸고 hydration한 문서는 그대로입니다. 라우트 모듈의 handle.title로 페이지 제목을 정하고, useNavigation()으로 다음 페이지를 받는 동안 로딩 막대를 보여 줍니다.',
    server: '요청 그리기',
    serverText:
      'createStaticHandler(routes).query(request)가 주소를 매치하고 loader를 실행합니다. redirect면 Response를, 아니면 StaticRouterProvider에 줄 context를 돌려줍니다. context.statusCode는 그린 뒤에 읽으세요 — 그리다가 난 오류는 500으로 바꿉니다. serializeHydrationData는 인라인 <script>에 넣을 수 있게 데이터를 이스케이프하고, 운영에서는 Error 메시지를 숨깁니다. routeAssets는 플러그인 manifest에서 매치된 라우트에 필요한 모듈과 스타일시트를 줍니다.',
    perRequest:
      '요청마다 context가 전역이 아니라 props로 전달되므로, 동시에 들어온 요청이 서로의 데이터를 볼 수 없습니다.',
    client: 'Hydration',
    clientText:
      'createBrowserRouter가 서버 데이터를 hydrationData로 받으면 첫 render에서 loader를 실행하지 않고 서버 HTML과 같게 그립니다. 첫 이동부터 브라우저에서 loader를 실행합니다.',
    node: 'Node 서버: @lithent/router/node',
    nodeText:
      'toRequest(req, res)는 Node 요청을 Request로 바꾸고(모든 header, body, 클라이언트가 떠나면 중단되는 signal), sendResponse(res, response)는 Response를 돌려보냅니다(status, Set-Cookie 하나씩, 스트림 body). Express, Fastify(request.raw, reply.raw), Koa(ctx.req, ctx.res), node:http에서 씁니다. Request와 Response를 쓰는 서버(Hono, Bun, Deno, Cloudflare Workers)는 받은 request를 바로 render에 넘깁니다. 개발 중에는 Vite 미들웨어를 먼저 걸고 나머지 주소는 모두 페이지로 처리합니다.',
    csp: '<ScrollRestoration nonce={nonce} />를 쓰면 hydration 전에 스크롤 위치를 복원하는 인라인 스크립트에 CSP nonce가 붙습니다.',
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
      <h2>{t.client}</h2>
      <p>{t.clientText}</p>
      <CodeBlock language="tsx" code={entryClient} />
      <h2>{t.node}</h2>
      <p>{t.nodeText}</p>
      <CodeBlock language="javascript" code={expressServer} />
      <p>{t.csp}</p>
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
