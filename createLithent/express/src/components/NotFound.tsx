import { pipe } from 'fp-pack';
import { component, render } from '@lithent/fp';
import { Link } from '@lithent/router';
import { Stack } from '@/ui';
import './NotFound.scoped.css';

const NotFound = component<{ message?: string }>(init =>
  pipe(
    init,
    render((_c, props) => (
      <section class="panel">
        <Stack gap="4" align="center">
          <p class="emoji">🥄</p>
          <h1 class="title">Page not found</h1>
          <p class="message">
            {props.message || 'There is no recipe or category at this address.'}
          </p>
          <span class="action">
            <Link to="/">Back to all recipes</Link>
          </span>
        </Stack>
      </section>
    ))
  )
);

export default NotFound;
