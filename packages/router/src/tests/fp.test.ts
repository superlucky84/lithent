import { it, expect, vi } from 'vitest';
import {
  pipeAsyncSideEffect,
  pipeWithDeps,
  runPipeResult,
  isSideEffect,
} from 'fp-pack';
import {
  guardRedirect,
  guardStatus,
  parseSearchStep,
  requestPipeline,
} from '../fp';
import { createStaticHandler } from '../server';

const request = new Request('https://app.test/?tag=a&tag=b');
const pipeline = pipeWithDeps(pipeAsyncSideEffect);

it('passes parsed search to a dependency-injected step without losing route fields', async () => {
  const result = await pipeline(
    { request, id: 3 },
    parseSearchStep(async raw => ({ tags: raw.tag })),
    (ctx, deps: { name: string }) => [ctx.search.tags, ctx.id, deps.name]
  )({ name: 'menu' });
  expect(runPipeResult(result)).toEqual([['a', 'b'], 3, 'menu']);
});

it('evaluates redirect effects lazily and skips the remaining route steps', async () => {
  const after = vi.fn();
  const result = await pipeAsyncSideEffect(
    { request },
    guardRedirect(async c => c.request.method === 'GET', '/login', 303),
    after
  );
  expect(isSideEffect(result)).toBe(true);
  expect(after).not.toHaveBeenCalled();
  const response = runPipeResult(result);
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('/login');
});

it('reports rejected search data as a 400 without exposing validator details', async () => {
  const result = await pipeAsyncSideEffect(
    { request },
    parseSearchStep({
      '~standard': { validate: () => ({ issues: [{ message: 'internal' }] }) },
    })
  );
  try {
    runPipeResult(result);
    expect.fail('expected invalid search to throw');
  } catch (error) {
    expect(error).toBeInstanceOf(Response);
    expect((error as Response).status).toBe(400);
    expect(await (error as Response).text()).toBe('');
  }
});

it('routes status failures to the SSR error boundary and runs sibling loader work in parallel', async () => {
  const started: string[] = [];
  let unblock!: () => void;
  const waiting = new Promise<void>(resolve => {
    unblock = resolve;
  });
  const handler = createStaticHandler(
    [
      {
        id: 'parent',
        path: '/',
        loader: async () => {
          started.push('parent');
          await waiting;
          return 'done';
        },
        children: [
          {
            id: 'child',
            index: true,
            Component: () => null,
            loader: async args => {
              started.push('child');
              unblock();
              return runPipeResult(
                await pipeAsyncSideEffect(
                  args,
                  guardStatus(c => c.request.method === 'GET', 403)
                )
              );
            },
          },
        ],
      },
    ],
    { pipeline: requestPipeline }
  );
  const result = await handler.query(request);
  expect(started).toEqual(['parent', 'child']);
  expect(result).toMatchObject({
    statusCode: 403,
    loaderData: { parent: 'done' },
  });
  expect(() => guardStatus(() => true, 200)).toThrow(RangeError);
});

it('continues through false guards and respects a thrown route response', async () => {
  const result = await pipeAsyncSideEffect(
    { request },
    guardStatus(() => false, 401),
    guardRedirect(() => false, '/login'),
    () => 'allowed'
  );
  expect(runPipeResult(result)).toBe('allowed');
  const response = new Response(null, { status: 422 });
  const parse = parseSearchStep(() => {
    throw response;
  });
  await expect(parse({ request })).rejects.toBe(response);
});

it('short-circuits unmatched and failed lazy routes before middleware', async () => {
  const middleware = vi.fn();
  const onError = vi.fn();
  const handler = createStaticHandler(
    [
      {
        path: '/broken',
        middleware: [middleware],
        lazy: async () => {
          throw new Error('offline');
        },
      },
    ],
    { pipeline: requestPipeline, onError }
  );
  expect(await handler.query(request)).toMatchObject({ statusCode: 404 });
  expect(
    await handler.query(new Request('https://app.test/broken'))
  ).toMatchObject({ statusCode: 500 });
  expect(onError).toHaveBeenCalledTimes(1);
  expect(middleware).not.toHaveBeenCalled();
});

it('preserves middleware, mutation and parallel revalidation order', async () => {
  const log: string[] = [];
  const handler = createStaticHandler(
    [
      {
        id: 'home',
        path: '/',
        Component: () => null,
        middleware: [
          async (_args, next) => {
            log.push('before');
            const res = await next();
            log.push('after');
            return res;
          },
        ],
        action: async ({ request }) => {
          log.push(await request.text());
          return 'saved';
        },
        loader: () => {
          log.push('load');
          return 'fresh';
        },
      },
    ],
    { pipeline: requestPipeline }
  );
  const result = await handler.query(
    new Request(request.url, { method: 'POST', body: 'save' })
  );
  expect(result).toMatchObject({
    statusCode: 200,
    loaderData: { home: 'fresh' },
    actionData: { home: 'saved' },
  });
  expect(log).toEqual(['before', 'save', 'load', 'after']);
});
