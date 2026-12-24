import { render } from 'lithent';
import { RouterProvider } from '@lithent/router';
import { createRecordedRouter } from '@/recorder';
import { routes } from '@/routes';
import '@/styles.css';

const router = createRecordedRouter(routes);

await router.ready();
render(<RouterProvider router={router} />, document.getElementById('app')!);
