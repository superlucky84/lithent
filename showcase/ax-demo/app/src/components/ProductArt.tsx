import { mount } from 'lithent';
import type { Product } from '@/data/types';

const HUES = { tea: 140, cups: 205, snacks: 28 };

/** A drawing instead of a photo. The color differs a little per product. */
export const ProductArt = mount<{ product: Product }>(() => ({ product }) => {
  const hue = HUES[product.category] + ((product.name.length * 7) % 30);
  const fill = `hsl(${hue} 38% 42%)`;

  return (
    <svg
      class="art"
      viewBox="0 0 120 90"
      aria-hidden="true"
      style={`background: hsl(${hue} 45% 90%)`}
    >
      {product.category === 'tea' && (
        <g fill={fill}>
          <rect x="38" y="22" width="44" height="54" rx="4" />
          <rect x="42" y="13" width="36" height="12" rx="3" />
          <path
            d="M60 38c10 4 10 18 0 24c-10-6-10-20 0-24z"
            fill={`hsl(${hue} 50% 88%)`}
          />
        </g>
      )}
      {product.category === 'cups' && (
        <g fill={fill}>
          <path d="M34 32h52c0 26-10 40-26 40S34 58 34 32z" />
          <rect x="44" y="72" width="32" height="5" rx="2" />
        </g>
      )}
      {product.category === 'snacks' && (
        <g fill={fill}>
          <circle cx="60" cy="46" r="26" />
          <g fill={`hsl(${hue} 50% 88%)`}>
            <circle cx="51" cy="38" r="4" />
            <circle cx="69" cy="42" r="4" />
            <circle cx="57" cy="58" r="4" />
          </g>
        </g>
      )}
    </svg>
  );
});
