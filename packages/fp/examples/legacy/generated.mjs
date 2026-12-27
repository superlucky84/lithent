import { pipe } from 'fp-pack';

export function install(bridge, cart) {
  return bridge.registerAction({
    name: 'legacyAdd',
    description: 'Add one item to the cart',
    confirm: true,
    run: () => pipe(cart, current => current.add()),
  });
}
