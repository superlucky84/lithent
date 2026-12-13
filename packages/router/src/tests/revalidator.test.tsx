import { afterEach, expect, it, vi } from 'vitest';
import { h, mount, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  RouterProvider,
  createMemoryRouter,
  createRouterHooks,
  useBeforeUnload,
  useRevalidator,
} from '../index';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

it('shares explicit revalidation across bound and unbound readers, bypassing staleTime and shouldRevalidate', async () => {
  let finish!: (value: string) => void;
  const loader = vi.fn((): string | Promise<string> => 'initial');
  let control!: ReturnType<typeof useRevalidator>;
  const Page = mount(() => {
    control = useRevalidator();
    return () => <b>{control.state}</b>;
  });
  const router = createMemoryRouter([
    {
      path: '/',
      id: 'page',
      loader,
      staleTime: Infinity,
      shouldRevalidate: () => false,
      Component: Page,
    },
  ]);
  const other = createMemoryRouter([{ path: '/' }]);
  cleanups.push(() => {
    router.dispose();
    other.dispose();
  });
  await router.ready();
  const Observer = mount(() => {
    const bound = createRouterHooks(router).useRevalidator();
    const isolated = createRouterHooks(other).useRevalidator();
    return () => (
      <span>
        {bound.state}/{isolated.state}
      </span>
    );
  });
  const host = document.createElement('div');
  cleanups.push(
    render(
      <div>
        <RouterProvider router={router} />
        <Observer />
      </div>,
      host
    )
  );
  expect(host.textContent).toBe('idleidle/idle');
  loader.mockImplementationOnce(
    () => new Promise<string>(resolve => (finish = resolve))
  );
  const task = control.revalidate();
  await vi.waitFor(() => expect(host.textContent).toBe('loadingloading/idle'));
  finish('fresh');
  await task;
  await vi.waitFor(() => expect(host.textContent).toBe('idleidle/idle'));
  expect(router.state.loaderData.page).toBe('fresh');
  expect(loader).toHaveBeenCalledTimes(2);
});

it('ignores obsolete completions and restores idle after rejection', async () => {
  const router = createMemoryRouter([{ path: '/' }]);
  cleanups.push(() => router.dispose());
  const first = Promise.withResolvers<void>();
  const latest = Promise.withResolvers<void>();
  vi.spyOn(router, 'invalidate')
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(latest.promise);
  let control!: ReturnType<typeof useRevalidator>;
  const View = mount(() => {
    control = createRouterHooks(router).useRevalidator();
    return () => <span>{control.state}</span>;
  });
  const host = document.createElement('div');
  cleanups.push(render(<View />, host));
  const old = control.revalidate();
  const current = control.revalidate();
  first.resolve();
  await old;
  expect(control.state).toBe('loading');
  latest.reject(new Error('offline'));
  await expect(current).rejects.toThrow('offline');
  expect(control.state).toBe('idle');
});

it('registers beforeunload only on client mount and removes the capture listener on unmount', () => {
  const callback = vi.fn((event: BeforeUnloadEvent) => event.preventDefault());
  const View = mount(() => {
    useBeforeUnload(callback, { capture: true });
    return () => <p>draft</p>;
  });
  const add = vi.spyOn(window, 'addEventListener');
  expect(renderToString(<View />)).toContain('draft');
  expect(add.mock.calls.some(([name]) => name === 'beforeunload')).toBe(false);
  const unmount = render(<View />, document.createElement('div'));
  try {
    expect(add).toHaveBeenCalledWith(
      'beforeunload',
      expect.any(Function),
      true
    );
    expect(
      window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    ).toBe(false);
  } finally {
    unmount();
  }
  window.dispatchEvent(new Event('beforeunload'));
  expect(callback).toHaveBeenCalledTimes(1);
});

it('keeps a shared beforeunload callback active until the last owner unmounts', () => {
  const warn = vi.fn((event: BeforeUnloadEvent) => event.preventDefault());
  const Editor = mount(() => {
    useBeforeUnload(warn, { capture: true });
    return () => <p>editor</p>;
  });
  const first = render(<Editor />, document.createElement('div'));
  const second = render(<Editor />, document.createElement('div'));
  const fire = () =>
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  first();
  try {
    expect(fire()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    second();
  }
  expect(fire()).toBe(true);
});

it('clears the indicator after navigation even if the abandoned loader ignores abort', async () => {
  const slow = Promise.withResolvers<string>();
  const started = Promise.withResolvers<AbortSignal>();
  let initial = true;
  const router = createMemoryRouter([
    {
      path: '/',
      loader: ({ request }) => {
        if (initial) return 'first';
        started.resolve(request.signal);
        return slow.promise;
      },
    },
    { path: '/next' },
  ]);
  cleanups.push(() => router.dispose());
  await router.ready();
  initial = false;
  let api!: ReturnType<typeof useRevalidator>;
  const Watch = mount(() => {
    api = createRouterHooks(router).useRevalidator();
    return () => <p>{api.state}</p>;
  });
  const host = document.createElement('div');
  cleanups.push(render(<Watch />, host));
  const task = api.revalidate();
  const signal = await started.promise;
  try {
    expect(api.state).toBe('loading');
    await router.navigate('/next');
    expect(signal.aborted).toBe(true);
    expect(api.state).toBe('idle');
    await vi.waitFor(() => expect(host.textContent).toBe('idle'));
  } finally {
    slow.resolve('obsolete');
    await task;
  }
});

it('stays idle when the latest refresh completes before an obsolete one', async () => {
  const router = createMemoryRouter([{ path: '/' }]);
  cleanups.push(() => router.dispose());
  const first = Promise.withResolvers<void>();
  vi.spyOn(router, 'invalidate')
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce();
  let api!: ReturnType<typeof useRevalidator>;
  const Watch = mount(() => {
    api = createRouterHooks(router).useRevalidator();
    return () => <p>{api.state}</p>;
  });
  cleanups.push(render(<Watch />, document.createElement('div')));
  const old = api.revalidate();
  await api.revalidate();
  expect(api.state).toBe('idle');
  first.resolve();
  await old;
  expect(api.state).toBe('idle');
});
