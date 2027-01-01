import { pipe } from 'fp-pack';
import { component, render } from '@lithent/fp';
import { Stack } from '@/ui';
import './NotFound.scoped.css';

const Oops = component<{ message?: string }>(init =>
  pipe(
    init,
    render((_c, props) => (
      <section class="panel">
        <Stack gap="4" align="center">
          <p class="emoji">🔥</p>
          <h1 class="title">Something went wrong</h1>
          <p class="message">
            {props.message ||
              'The page failed to load. Check the server log for details.'}
          </p>
          <a href="/" class="action">
            Back to all recipes
          </a>
        </Stack>
      </section>
    ))
  )
);

export default Oops;
