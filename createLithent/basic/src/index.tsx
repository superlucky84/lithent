import { render } from 'lithent';
import { RouterProvider } from '@lithent/router';
import { router } from '@/router';
import '@/tokens.css';
import '@/reset.css';

// Draw once the first page's module has loaded.
router.ready().then(() => {
  render(<RouterProvider router={router} />, document.getElementById('app')!);
});
