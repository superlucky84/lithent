import { createRequire } from 'node:module';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><body></body>');
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  Node: dom.window.Node,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Text: dom.window.Text,
  DocumentFragment: dom.window.DocumentFragment,
  SVGElement: dom.window.SVGElement,
});
let errors = [];
process.on('uncaughtException', e => errors.push(e.message));
const { h, mount, render, mountCallback } = await import(process.argv[2]);
const wait = () => new Promise(r => setTimeout(r, 20));
const report = async (name, steps) => {
  errors = [];
  const box = document.createElement('div');
  document.body.appendChild(box);
  const log = [];
  await steps(box, log);
  console.log(
    `== ${name}\n   ${log.join('\n   ')}\n   errors: ${JSON.stringify(errors)}`
  );
};
// V1: the throwing component re-renders itself (no parent involved)
await report('V1 child renews itself and throws', async (box, log) => {
  let bad = false,
    childRenew,
    inc;
  const Child = mount(r => {
    childRenew = v => {
      bad = v;
      r();
    };
    return () => {
      if (bad) throw new Error('child-self');
      return h('b', null, 'child-ok');
    };
  });
  const App = mount(r => {
    let n = 0;
    inc = () => {
      n++;
      r();
    };
    return () => h('div', null, h('i', null, 'n=' + n), h(Child));
  });
  render(h(App), box);
  await wait();
  childRenew(true);
  await wait();
  log.push('after throw  ' + box.innerHTML);
  childRenew(false);
  await wait();
  log.push('cause gone   ' + box.innerHTML);
  inc();
  await wait();
  log.push('parent n++   ' + box.innerHTML);
});
// V2: parent re-renders, child throws (the stuck case)
await report('V2 parent renews, child throws', async (box, log) => {
  let bad = false,
    setBad,
    inc;
  const Child = mount(() => () => {
    if (bad) throw new Error('child');
    return h('b', null, 'child-ok');
  });
  const App = mount(r => {
    let n = 0;
    setBad = v => {
      bad = v;
      r();
    };
    inc = () => {
      n++;
      r();
    };
    return () => h('div', null, h('i', null, 'n=' + n), h(Child));
  });
  render(h(App), box);
  await wait();
  setBad(true);
  await wait();
  log.push('after throw  ' + box.innerHTML);
  setBad(false);
  await wait();
  log.push('cause gone   ' + box.innerHTML);
  inc();
  await wait();
  log.push('parent n++   ' + box.innerHTML);
});
// V3: the parent's own render throws
await report('V3 parent render itself throws', async (box, log) => {
  let bad = false,
    setBad,
    inc;
  const App = mount(r => {
    let n = 0;
    setBad = v => {
      bad = v;
      r();
    };
    inc = () => {
      n++;
      r();
    };
    return () => {
      if (bad) throw new Error('parent');
      return h('div', null, h('i', null, 'n=' + n));
    };
  });
  render(h(App), box);
  await wait();
  setBad(true);
  await wait();
  log.push('after throw  ' + box.innerHTML);
  setBad(false);
  await wait();
  log.push('cause gone   ' + box.innerHTML);
  inc();
  await wait();
  log.push('parent n++   ' + box.innerHTML);
});
// V4: a new child mounted during the update throws in setup; does the unmount of a replaced sibling run early?
await report('V4 late child throws in setup', async (box, log) => {
  let showLate = false,
    toggle,
    inc;
  const cleanups = [];
  const Old = mount(() => {
    mountCallback(() => () => cleanups.push('Old cleaned'));
    return () => h('u', null, 'old');
  });
  const Late = mount(() => {
    throw new Error('late-setup');
  });
  const App = mount(r => {
    let n = 0;
    toggle = v => {
      showLate = v;
      r();
    };
    inc = () => {
      n++;
      r();
    };
    return () =>
      h(
        'div',
        null,
        h('i', null, 'n=' + n),
        showLate ? h('p', null, 'replaced') : h(Old),
        showLate ? h(Late) : null
      );
  });
  render(h(App), box);
  await wait();
  toggle(true);
  await wait();
  log.push(
    'after throw  ' + box.innerHTML + '  cleanups=' + JSON.stringify(cleanups)
  );
  toggle(false);
  await wait();
  log.push('cause gone   ' + box.innerHTML);
  inc();
  await wait();
  log.push('parent n++   ' + box.innerHTML);
});
