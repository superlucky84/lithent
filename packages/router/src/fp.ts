import type { RequestStages } from './server';
import { pipeAsyncSideEffect, runPipeResult, SideEffect } from 'fp-pack';
import { redirect } from './errors';
import { parseRawSearch, runSearchValidator } from './router';
import type { SearchData, SearchValidator } from './router';

type Predicate<T> = (input: T) => boolean | PromiseLike<boolean>;

/** A true predicate short-circuits the pipeline with a router redirect. */
export function guardRedirect<T>(
  predicate: Predicate<T>,
  location: string,
  status: 301 | 302 | 303 | 307 | 308 = 302
) {
  return async (input: T) =>
    (await predicate(input))
      ? SideEffect.of(() => redirect(location, status), 'redirect')
      : input;
}

// Returning an error response from a loader would treat its body as data.
// Throw only when runPipeResult evaluates the effect at the route boundary.
function failure(status: number) {
  return SideEffect.of((): never => {
    throw new Response(null, { status });
  }, 'status');
}

export function guardStatus<T>(predicate: Predicate<T>, status: number) {
  if (!Number.isInteger(status) || status < 400 || status > 599)
    throw new RangeError('Expected an HTTP error status (400–599)');
  return async (input: T) =>
    (await predicate(input)) ? failure(status) : input;
}

/** Parse a route request once using the same query semantics as validateSearch. */
export function parseSearchStep<V extends SearchValidator>(validator: V) {
  return async <T extends { request: Request }>(input: T) => {
    const raw = parseRawSearch(new URL(input.request.url).search);
    try {
      const search = (await runSearchValidator(
        validator,
        raw
      )) as SearchData<V>;
      const { search: _old, ...rest } = input as T & { search?: unknown };
      return { ...rest, search };
    } catch (error) {
      if (input.request.signal.aborted || error instanceof Response)
        throw error;
      return failure(400);
    }
  };
}

/** Keep the router's middleware, error reporting and parallel loaders intact. */
export async function requestPipeline(stages: RequestStages) {
  const result = await pipeAsyncSideEffect(
    stages,
    s => s.match() ?? SideEffect.of(s.missing, 'not-found'),
    async matches => {
      const early = await stages.prepare(matches);
      return early ? SideEffect.of(() => early, 'module-error') : matches;
    },
    matches => stages.dispatch(matches)
  );
  return runPipeResult(result);
}
