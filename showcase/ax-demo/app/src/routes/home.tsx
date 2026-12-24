import { mount } from 'lithent';
import { Link, useSearchParams } from '@lithent/router';
import { ProductArt } from '@/components/ProductArt';
import { Promo } from '@/components/Promo';
import { catalogStore } from '@/data/catalog';
import { formatPrice } from '@/data/format';

const SHELVES = [
  { id: 'all', name: 'Everything', to: '/' },
  { id: 'tea', name: 'Tea', to: '/?category=tea' },
  { id: 'cups', name: 'Cups & pots', to: '/?category=cups' },
  { id: 'snacks', name: 'Snacks', to: '/?category=snacks' },
];

export default mount(renew => {
  const catalog = catalogStore(renew);
  const [search] = useSearchParams();

  return () => {
    const current = search.value.get('category') ?? 'all';
    const { products } = catalog;

    return (
      <div>
        <Promo />
        <ul class="shelves">
          {SHELVES.map(shelf => (
            <li key={shelf.id}>
              <Link
                to={shelf.to}
                class="chip"
                aria-current={shelf.id === current ? 'page' : 'false'}
              >
                {shelf.name}
              </Link>
            </li>
          ))}
        </ul>
        <div class="shelf-title">
          <h1>{SHELVES.find(shelf => shelf.id === current)?.name}</h1>
          <p id="count">{products.length} products</p>
        </div>
        <ul class="products">
          {products.map(product => (
            <li key={product.id}>
              <Link to={`/products/${product.id}`} class="card">
                <ProductArt product={product} />
                <h2>{product.name}</h2>
                <p>{product.note}</p>
                <strong>{formatPrice(product.price)}</strong>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  };
});
