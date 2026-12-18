import { h, mount, render } from 'lithent';
import {
  AgentScope,
  connectWebMCP,
  createAgentBridge,
} from 'lithent/agent';
import type {
  AgentBridge,
  WebMCPModelContext,
  WebMCPTool,
} from 'lithent/agent';
import {
  Form,
  Link,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  redirect,
} from '@lithent/router';
import type { RouteProps } from '@lithent/router';
import {
  RouterAgent,
  connectRouterAgent,
  defineRouteAgent,
} from '@lithent/router/agent';

declare global {
  interface Window {
    agentRouterFixture: {
      bridge: AgentBridge;
      mcpTools: Map<string, WebMCPTool>;
      setApprove: (next: boolean) => void;
      toggleSidebar: (show: boolean) => void;
      disposeSidebar: () => void;
    };
  }
}

const items = [
  { id: '1', title: 'Alpha', done: false, secret: 'never-expose' },
  { id: '2', title: 'Beta', done: false, secret: 'never-expose-2' },
];

const mainRouter = createMemoryRouter(
  [
    {
      id: 'root',
      path: '/',
      Component: mount(() => () => (
        <main>
          <RouterAgent />
          <nav>
            <Link to="/">Home</Link>
          </nav>
          <Outlet />
        </main>
      )),
      children: [
        {
          id: 'home',
          index: true,
          loader: () => ({
            items: items.map(({ id, title, done }) => ({ id, title, done })),
            secretToken: 'top-secret',
          }),
          action: async ({ request }) => {
            const fd = await request.formData();
            const title = String(fd.get('title') || '').trim();
            const next = {
              id: String(items.length + 1),
              title,
              done: false,
              secret: 'hidden',
            };
            items.push(next);
            return { createdId: next.id };
          },
          handle: defineRouteAgent({
            title: 'Home',
            exposeLoaderData: ['items'],
            exposeActionData: ['createdId'],
            actions: [
              {
                name: 'add_item',
                description: 'Add a new item',
                method: 'POST',
                params: { title: { type: String, required: true } },
              },
            ],
          }),
          Component: mount<RouteProps>(() => props => {
            const data = props.loaderData as {
              items: { id: string; title: string; done: boolean }[];
            };
            return (
              <section>
                <h1>Items</h1>
                <Form method="post">
                  <input name="title" placeholder="New title" />
                  <button type="submit">Add</button>
                </Form>
                <ul class="items">
                  {data.items.map(item => (
                    <li key={item.id}>
                      <Link to={`/items/${item.id}`}>
                        {item.id}:{item.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          }),
        },
        {
          id: 'detail',
          path: 'items/:id',
          loader: ({ params }) =>
            items.find(i => i.id === params.id) || null,
          action: async ({ params, request }) => {
            if (request.method === 'DELETE') {
              const idx = items.findIndex(i => i.id === params.id);
              if (idx >= 0) items.splice(idx, 1);
              return redirect('/');
            }
            return { ok: true };
          },
          handle: defineRouteAgent({
            title: 'Detail',
            exposeLoaderData: ['id', 'title', 'done'],
            actions: [
              {
                name: 'delete_item',
                description: 'Delete item',
                method: 'DELETE',
              },
            ],
          }),
          Component: mount<RouteProps>(() => props => {
            const item = props.loaderData as {
              id: string;
              title: string;
            } | null;
            return (
              <section>
                <h1 class="detail-title">{item ? item.title : 'Missing'}</h1>
              </section>
            );
          }),
        },
      ],
    },
  ],
  { initialEntries: ['/'] }
);

const sidebarRouter = createMemoryRouter(
  [
    {
      id: 'sb-home',
      path: '/help',
      Component: mount(() => () => <aside class="sidebar">Help Home</aside>),
    },
    {
      id: 'sb-faq',
      path: '/help/faq',
      Component: mount(() => () => <aside class="sidebar">Help FAQ</aside>),
    },
  ],
  { initialEntries: ['/help'] }
);

const bridge = createAgentBridge();
let approve = false;
bridge.setConfirmHandler(() => approve);

const mcpTools = new Map<string, WebMCPTool>();
const mockModelContext: WebMCPModelContext = {
  registerTool: (tool, options) => {
    mcpTools.set(tool.name, tool);
    options?.signal?.addEventListener('abort', () => {
      mcpTools.delete(tool.name);
    });
  },
};
connectWebMCP(bridge, { target: mockModelContext });

let showSidebar = true;
let renewRoot: (() => void) | null = null;
let sidebarConn: ReturnType<typeof connectRouterAgent> | null = null;

const App = mount(renew => {
  renewRoot = renew;
  return () => (
    <AgentScope bridge={bridge}>
      <RouterProvider router={mainRouter} />
      {showSidebar && <RouterProvider router={sidebarRouter} isolated />}
    </AgentScope>
  );
});

Promise.all([mainRouter.ready(), sidebarRouter.ready()]).then(() => {
  sidebarConn = connectRouterAgent(sidebarRouter, bridge, {
    scopeId: 'sidebar',
  });
  render(<App />, document.getElementById('app')!);

  window.agentRouterFixture = {
    bridge,
    mcpTools,
    setApprove: next => {
      approve = next;
    },
    toggleSidebar: show => {
      showSidebar = show;
      renewRoot?.();
    },
    disposeSidebar: () => {
      sidebarConn?.dispose();
      sidebarRouter.dispose();
    },
  };
});
