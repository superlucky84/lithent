import { mount } from 'lithent';
import {
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  isRouteErrorResponse,
} from '@lithent/router';
import type { RouteErrorBoundaryProps } from '@lithent/router';
import { Toasts } from '@/components/Toasts';
import { cartStore, countItems } from '@/data/cart';
import { showToast } from '@/data/toasts';
import { sendReport } from '@/recorder';

const report = async () => {
  const { name } = await sendReport();
  showToast(`Thank you. We saved ${name}.`);
};

const Header = mount(() => () => (
  <header class="header">
    <Link to="/" class="brand">
      Leaf &amp; Cup
    </Link>
    <button type="button" class="report" onClick={report}>
      Report a problem
    </button>
  </header>
));

const TabBar = mount(renew => {
  const cart = cartStore(renew);

  return () => {
    const count = countItems(cart.lines);
    return (
      <nav class="tabs" aria-label="Main">
        <NavLink to="/" end>
          Shop
        </NavLink>
        <NavLink to="/cart">Cart{count > 0 && ` (${count})`}</NavLink>
        <NavLink to="/account">Account</NavLink>
      </nav>
    );
  };
});

export default mount(() => () => (
  <div class="shell">
    <Header />
    <main>
      <Outlet />
    </main>
    <Toasts />
    <TabBar />
    <ScrollRestoration />
  </div>
));

export const ErrorBoundary = mount<RouteErrorBoundaryProps>(
  (_renew, props) => () => (
    <section class="empty">
      <h1>
        {isRouteErrorResponse(props.error) && props.error.status === 404
          ? 'We could not find this page'
          : 'Something went wrong'}
      </h1>
      <Link to="/">Back to the shop</Link>
    </section>
  )
);
