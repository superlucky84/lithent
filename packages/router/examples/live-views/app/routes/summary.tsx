import { pipe, pipeWithDeps } from 'fp-pack';
import { fTags } from 'lithent/ftags';
import type { WDom } from 'lithent';
import type { Route } from './+types/summary';
import { load, act } from '../storage.server.mjs';

export function loader({ request }: Route.LoaderArgs) {
  const { deps, canIncrement } = load('orders', request);
  return { deps, canIncrement };
}

export const action = ({ request }: Route.ActionArgs) => act('orders', request);

type Deps = Route.ComponentProps['loaderData']['deps'];
const view: (input: number, deps: Deps) => WDom = (_input, deps) =>
  fTags.h1({}, 'Orders ' + deps.count);

export default function Page({ loaderData }: Route.ComponentProps) {
  return (
    <div>
      {pipeWithDeps(pipe)(0, view)(loaderData.deps)}
      {loaderData.canIncrement && (
        <form method="post">
          <button name="operation" value="increment">
            Add order
          </button>
        </form>
      )}
    </div>
  );
}
