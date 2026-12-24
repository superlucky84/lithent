import { mount, mountCallback } from 'lithent';
import { getJson } from '@/data/api';

type PromoContent = { title: string; text: string };

/** This week's offer, above the shelf. */
export const Promo = mount(renew => {
  let promo: PromoContent | null = null;

  mountCallback(() => {
    getJson<PromoContent>('/api/promo').then(content => {
      promo = content;
      renew();
    });
  });

  return () =>
    promo && (
      <section class="promo">
        <h2>{promo.title}</h2>
        <p>{promo.text}</p>
      </section>
    );
});
