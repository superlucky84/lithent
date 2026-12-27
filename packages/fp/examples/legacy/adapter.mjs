// Tape contents are observations, never executable selectors or host method names.
// Only capabilities explicitly mapped by the application can be proposed.
const actions = [
  {
    selector: '#add',
    name: 'legacyAdd',
    description: 'Add one item to the cart',
    method: 'add',
  },
  {
    selector: '#clear',
    name: 'legacyClear',
    description: 'Empty the cart',
    method: 'clear',
  },
];

function candidates(tape) {
  if (tape?.schema !== 'axtape@1' || !Array.isArray(tape.events))
    throw new Error('Expected axtape@1');
  const pin = tape.pinnedTarget?.target?.selector;
  const clicked = new Set(
    tape.events
      .filter(e => e.kind === 'click' || e.kind === 'tap')
      .map(e => e.target?.selector)
  );
  const matches = actions.filter(
    a => clicked.has(a.selector) && (!pin || pin === a.selector)
  );
  if (!matches.length)
    throw new Error('Record a click on an approved cart control');
  return matches;
}

export function prompt(tape) {
  const choices = candidates(tape).map(({ name, description }) => ({
    name,
    description,
  }));
  return (
    'Select a recorded action. Return JSON with only the name field. Available actions ' +
    JSON.stringify(choices)
  );
}

export function generate(tape, proposal) {
  const action = candidates(tape).find(a => a.name === proposal?.name);
  if (!action) throw new Error('Unrecorded or unknown action');
  return `import { pipe } from 'fp-pack';

export function install(bridge, cart) {
  return bridge.registerAction({
    name: '${action.name}',
    description: '${action.description}',
    confirm: true,
    run: () => pipe(cart, current => current.${action.method}()),
  });
}
`;
}
