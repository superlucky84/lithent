import { store } from 'lithent/helper';
import { getJson } from '@/data/api';
import type { Product } from '@/data/types';

/** The products on the shelf. The home page and the header read them. */
export const catalogStore = store<{ products: Product[] }>({ products: [] });

const catalog = catalogStore();

/** Loader of the home page: `/`, or `/?category=tea` for one shelf. */
export const loadCatalog = async ({ request }: { request: Request }) => {
  const { search } = new URL(request.url);
  const products = await getJson<Product[]>(`/api/products${search}`);
  // Another shelf was chosen while this one was loading.
  if (!request.signal.aborted) catalog.products = products;
  return null;
};
