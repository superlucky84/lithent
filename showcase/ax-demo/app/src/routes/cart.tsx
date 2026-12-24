import { mount } from 'lithent';
import { Link } from '@lithent/router';
import { ProductArt } from '@/components/ProductArt';
import { sendJson } from '@/data/api';
import { addToCart, cartStore, emptyCart, totalPrice } from '@/data/cart';
import { formatPrice } from '@/data/format';

export default mount(renew => {
  const cart = cartStore(renew);
  let order: { number: number } | null = null;
  let isSending = false;

  const checkout = async () => {
    if (isSending) return;
    isSending = true;
    try {
      order = await sendJson<{ number: number }>('POST', '/api/orders', {
        items: cart.lines.map(({ product, count }) => [product.id, count]),
      });
    } finally {
      isSending = false;
    }
    emptyCart();
    renew();
  };

  return () => {
    if (order) {
      return (
        <section class="empty">
          <h1>Order {order.number} is on its way</h1>
          <Link to="/">Back to the shop</Link>
        </section>
      );
    }
    if (cart.lines.length === 0) {
      return (
        <section class="empty">
          <h1>Your cart is empty</h1>
          <Link to="/">Look around the shop</Link>
        </section>
      );
    }
    return (
      <div>
        <h1>Cart</h1>
        <ul class="lines">
          {cart.lines.map(({ product, count }) => (
            <li key={product.id}>
              <ProductArt product={product} />
              <div>
                <h2>{product.name}</h2>
                <p>{formatPrice(product.price)}</p>
              </div>
              <div class="stepper">
                <button
                  type="button"
                  aria-label={`One less ${product.name}`}
                  onClick={() => addToCart(product, -1)}
                >
                  −
                </button>
                <span>{count}</span>
                <button
                  type="button"
                  aria-label={`One more ${product.name}`}
                  onClick={() => addToCart(product)}
                >
                  +
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div class="checkout">
          <p>
            Total <strong>{formatPrice(totalPrice(cart.lines))}</strong>
          </p>
          <button type="button" class="primary" onClick={checkout}>
            Place order
          </button>
        </div>
      </div>
    );
  };
});
