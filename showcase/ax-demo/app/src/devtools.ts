import type { Router } from '@lithent/router';
import { connectLithentAxtape } from '@lithent/router/axtape';

export const connectDevtools = (router: Router) => {
  connectLithentAxtape({ router });
};
