import { mount } from 'lithent';
import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';
import { ProductArt } from '@/components/ProductArt';
import { getJson } from '@/data/api';
import { addToCart } from '@/data/cart';
import { formatPrice } from '@/data/format';
import { showToast } from '@/data/toasts';
import type { Product } from '@/data/types';

export const loader = ({ params }: LoaderFunctionArgs) =>
  getJson<Product>(`/api/products/${params.id}`);

export default mount<RouteProps<typeof loader>>(() => ({ loaderData }) => {
  const add = () => {
    addToCart(loaderData);
    showToast(`${loaderData.name} is in your cart.`);
  };

  return (
    <article class="product">
      <ProductArt product={loaderData} />
      <h1>{loaderData.name}</h1>
      <p>{loaderData.note}</p>
      <strong>{formatPrice(loaderData.price)}</strong>
      <button type="button" class="primary" onClick={add}>
        Add to cart
      </button>
    </article>
  );
});
