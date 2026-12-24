import { render } from 'lithent';
import { RouterProvider } from '@lithent/router';
import { createRecordedRouter } from '@/recorder';
import { routes } from '@/routes';
import '@/styles.css';

const router = createRecordedRouter(routes);

if (import.meta.env.DEV) {
  const { connectDevtools } = await import('@/devtools');
  connectDevtools(router);
}

await router.ready();
render(<RouterProvider router={router} />, document.getElementById('app')!);
