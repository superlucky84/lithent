import { createFlightRecorder } from '@axtape/core/recorder';
import { h, mount, mountCallback, render } from 'lithent';
import { createAgentBridge, registerAgentTool } from 'lithent/agent';
import type { AgentBridge } from 'lithent/agent';
import { ErrorBoundary } from 'lithent/helper';
import {
  Form,
  Link,
  Outlet,
  RouterProvider,
  ScrollRestoration,
  createBrowserRouter,
  useFetcher,
} from '@lithent/router';
import type { RouteObject } from '@lithent/router';
import { createLithentRecorder } from '@lithent/router/recorder';

declare global {
  interface Window {
    /** Set by the server of ax-recorder.spec.ts: the app without its two races. */
    FIXED?: boolean;
    recorderFixture: {
      bridge: AgentBridge;
      tape: () => unknown;
      dispose: () => void;
    };
  }
}

const bridge = createAgentBridge();
registerAgentTool(bridge, {
  name: 'save_note',
  description: 'Save a note',
  params: { text: { type: String, required: true } },
  run: ({ text }) => ({ saved: text }),
});

const lithent = createLithentRecorder({
  bridge,
  onError: () =>
    fetch('/tapes', {
      method: 'POST',
      body: JSON.stringify(recorder.exportTape('error screen')),
    }),
});
const recorder = createFlightRecorder({ adapters: [lithent] });
recorder.start();

/** Both races write here, outside the state that the router keeps in order. */
const store = { search: '', total: '', listeners: new Set<() => void>() };
const write = (key: 'search' | 'total', text: string) => {
  store[key] = text;
  store.listeners.forEach(listener => listener());
};
const read = (path: string) => fetch(path).then(response => response.text());
let latestTotal = 0;

const Shell = mount(renew => {
  const day = useFetcher({ key: 'day' });
  const month = useFetcher({ key: 'month' });
  mountCallback(() => {
    store.listeners.add(renew);
    return () => store.listeners.delete(renew);
  });
  return () => (
    <div>
      <nav>
        <Link id="home" to="/">
          home
        </Link>
        <Link id="a" to="/search/a">
          a
        </Link>
        <Link id="b" to="/search/b">
          b
        </Link>
        <Link id="long" to="/long">
          long
        </Link>
        <Link id="broken" to="/broken">
          broken
        </Link>
        <Link id="crash" to="/crash">
          crash
        </Link>
        <Link id="missing" to="/no/such/page">
          missing
        </Link>
        <Link id="widget" to="/widget">
          widget
        </Link>
      </nav>
      <button id="day" onClick={() => day.load('/totals/day')}>
        day
      </button>
      <button id="month" onClick={() => month.load('/totals/month')}>
        month
      </button>
      <p id="search">{store.search}</p>
      <p id="total">{store.total}</p>
      <Outlet />
      <ScrollRestoration />
    </div>
  );
});

const Home = mount(() => () => (
  <Form method="post" action="/notes">
    <input id="email" name="email" />
    <button id="save">save</button>
  </Form>
));

const Tall = mount(() => () => <div style="height: 5000px">tall</div>);
const Result = mount(() => () => <p>results</p>);
const Broken = mount(() => (): never => {
  throw new Error('render failed');
});
const Widget = mount(() => () => (
  <ErrorBoundary
    fallback={() => <p id="fallback">widget failed</p>}
    onError={lithent.capture}
  >
    <Broken />
  </ErrorBoundary>
));
const Failure = mount<{ error: { message?: string; status?: number } }>(
  (_renew, props) => () => (
    <p id="failure">{String(props.error.status ?? props.error.message)}</p>
  )
);

const routes = [
  {
    id: 'shell',
    path: '/',
    Component: Shell,
    ErrorBoundary: Failure,
    children: [
      { id: 'home', index: true, Component: Home },
      {
        id: 'search',
        path: 'search/:q',
        Component: Result,
        loader: async ({
          params,
          request,
        }: {
          params: { q?: string };
          request: Request;
        }) => {
          const text = await read(`/api/search/${params.q}`);
          if (!(window.FIXED && request.signal.aborted)) write('search', text);
          return null;
        },
      },
      {
        id: 'totals',
        path: 'totals/:range',
        loader: async ({ params }: { params: { range?: string } }) => {
          const turn = ++latestTotal;
          const text = await read(`/api/totals/${params.range}`);
          if (!(window.FIXED && turn !== latestTotal)) write('total', text);
          return null;
        },
      },
      {
        id: 'notes',
        path: 'notes',
        Component: Result,
        action: async () => ({ saved: true }),
      },
      { id: 'long', path: 'long', Component: Tall },
      { id: 'crash', path: 'crash', Component: Broken },
      { id: 'widget', path: 'widget', Component: Widget },
      {
        id: 'broken',
        path: 'broken',
        loader: () => {
          throw new Error('loader failed');
        },
      },
    ],
  },
] as unknown as RouteObject[];

const router = lithent.connect(createBrowserRouter, routes);
window.recorderFixture = {
  bridge,
  tape: () => recorder.exportTape(),
  dispose: () => {
    lithent.dispose();
    recorder.stop();
  },
};
render(h(RouterProvider, { router }), document.getElementById('app')!);
