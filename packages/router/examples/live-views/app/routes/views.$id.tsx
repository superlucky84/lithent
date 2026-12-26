import { mount, mountCallback, ref } from 'lithent';
import { mountLive } from 'lithent/live';
import { sandboxFpRuntimeCode } from 'lithent/live/runtime/fp';
import { load, act } from '../storage.server.mjs';
import type { Route } from './+types/views.$id';

export const loader = ({ params, request }: Route.LoaderArgs) =>
  load(params.id, request);
export const action = ({ params, request }: Route.ActionArgs) =>
  act(params.id, request);

const Sandbox = mount<Route.ComponentProps['loaderData']>((_, props) => {
  const host = ref<HTMLDivElement | null>(null);
  mountCallback(() => {
    let disposed = false;
    const handle = mountLive({
      container: host.value!,
      mode: 'sandbox',
      allowNetwork: false,
      runtimeCode: sandboxFpRuntimeCode,
      props: props.deps,
      code:
        'return mount((_renew,props)=>()=>pipeWithDeps(pipe)(0,(' +
        props.source +
        '\n))(props));',
    });
    void handle.catch(() => {
      if (!disposed && host.value)
        host.value.textContent = 'Could not load this view.';
    });
    return () => {
      disposed = true;
      void handle.then(
        h => h.destroy(),
        () => {}
      );
    };
  });
  return () => <div ref={host} />;
});

export default function View({ loaderData, params }: Route.ComponentProps) {
  return (
    <div>
      <Sandbox key={JSON.stringify([params.id, loaderData])} {...loaderData} />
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
