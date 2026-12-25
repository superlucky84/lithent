/**
 * Writes the page (docs/ax-demo/DESIGN.md DC-7) in English and Korean from
 * what `pnpm handoff` recorded and from the measurements in `results/`.
 */
import {
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { AxTapeV1 } from '@axtape/core';
import { bugs } from '../bugs.ts';
import type { Bug } from '../bugs.ts';
import { linesOf } from '../handoff/lines.ts';
import type { Line } from '../handoff/lines.ts';
import { summarize } from '../measure/results.ts';
import type { Results } from '../measure/results.ts';
import { setups } from '../variants.ts';
import { copy } from './copy.ts';

const root = resolve(import.meta.dirname, '..');
const recorded = join(root, 'handoff/recorded');
const dist = join(root, 'dist');
const read = (file: string) => readFileSync(file, 'utf8');

const order: Bug['id'][] = ['blocker', 'overlay', 'scroll', 'race'];
const tapes = new Map(
  order.map(id => {
    const text = read(join(recorded, `${id}.json`));
    return [id, { text, lines: linesOf(id, JSON.parse(text) as AxTapeV1) }];
  })
);
type Replay = {
  status: string;
  expectation: { selector: string; text: string; actual: string };
};
const replays: Record<'shop' | 'corrected', Replay> = JSON.parse(
  read(join(recorded, 'replays.json'))
);
const models = readdirSync(join(root, 'results'), { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(({ name }) => {
    const results: Results = JSON.parse(
      read(join(root, 'results', name, 'results.json'))
    );
    return { name, results, summary: summarize(results) };
  })
  .reverse();

const scrolls = tapes.get('scroll')!.lines.filter(l => l.kind === 'scroll');
const answers = tapes.get('race')!.lines.filter(l => l.kind === 'answer');
const pages = copy({
  left: scrolls[0]!.to,
  moved: scrolls.at(-1)!.to - scrolls[0]!.to,
  late: answers.at(-1)!.at! - answers.at(-2)!.at!,
});
type Copy = (typeof pages)['en'];

const escape = (text: string) =>
  text.replace(/[&<>]/g, char => `&#${char.charCodeAt(0)};`);
/** The pictures have two pixels for each one on the page. */
const sizeOf = (picture: string) => {
  const png = readFileSync(join(recorded, `${picture}.png`));
  return `width="${png.readUInt32BE(16) / 2}" height="${png.readUInt32BE(20) / 2}"`;
};
/** The reports are written with the quotation marks of a keyboard. */
const curly = (text: string) => text.replace(/"([^"]+)"/g, '“$1”');
/** `claude-sonnet-5-6` is called Claude Sonnet 5.6. */
const nameOfModel = (id: string) =>
  id
    .replace(/-(\d+)-(\d+)$/, ' $1.$2')
    .replace(/-/g, ' ')
    .replace(/\b[a-z]/g, char => char.toUpperCase());

const tapeOf = (t: Copy, lines: Line[]) =>
  `<ol class="tape">${lines
    .map(line => {
      const safe = Object.fromEntries(
        Object.entries(line).map(([key, value]) => [
          key,
          typeof value === 'string' ? escape(value) : value,
        ])
      ) as Line;
      const say = t.says[line.kind] as (line: Line) => string;
      const from =
        line.at !== undefined
          ? t.seconds(line.at)
          : line.kind === 'covered'
            ? 'axtape'
            : 'Lithent';
      return `<li${line.isCause ? ' class="cause"' : ''}><span class="at">${from}</span><span>${line.isCause ? `<span class="hidden">${t.cause}: </span>` : ''}${say(safe)}</span></li>`;
    })
    .join('')}</ol>`;

const replayOf = (t: Copy) => `
      <h3>${t.replayTitle}</h3>
      <p>${t.replayNote}</p>
      <pre><code>npx @axtape/core repro reports/report-1.json \\
  --url http://127.0.0.1:4173 --expect '#count=4 products'</code></pre>
      <div class="replays">${(
        [
          [t.before, replays.shop],
          [t.after, replays.corrected],
        ] as const
      )
        .map(
          ([when, { status, expectation }]) =>
            `<p><small>${when}</small><strong>${status}</strong><code>${expectation.selector}</code>: ${expectation.actual}</p>`
        )
        .join('')}</div>`;

const bugOf = (t: Copy, id: Bug['id']) => {
  const { title, report, alt, screen, settles } = t.bugs[id];
  const { text, lines } = tapes.get(id)!;
  return `
  <section class="bug" id="${id}">
    <h2>${title}</h2>
    <figure>
      <img src="./${id}.png" alt="${escape(alt)}" ${sizeOf(id)} loading="lazy" />
      <figcaption>${escape(screen)}</figcaption>
    </figure>
    <div>
      <h3>${t.said}</h3>
      <blockquote>${escape(curly(report ?? bugs.find(bug => bug.id === id)!.report))}</blockquote>
      <h3>${id === 'race' ? t.arrivesFromCustomer : t.arrives}</h3>
      ${tapeOf(t, lines)}
      <p>${settles}</p>
      <details><summary>${t.whole}</summary><pre><code>${escape(text)}</code></pre></details>
      ${id === 'race' ? replayOf(t) : ''}
    </div>
  </section>`;
};

const callsOf = (t: Copy) => `
    <div class="scroll"><table>
      <caption>${t.callsCaption}</caption>
      <thead>
        <tr><th rowspan="2" class="bugs">${t.bug}</th>${models.map(({ name }) => `<th scope="colgroup" colspan="${setups.length}">${nameOfModel(name)}</th>`).join('')}</tr>
        <tr>${models.map(() => setups.map(setup => `<th scope="col">${t.setups[setup]}</th>`).join('')).join('')}</tr>
      </thead>
      <tbody>${order
        .map(
          id =>
            `<tr data-bug="${id}"><th scope="row">${t.bugs[id].title}</th>${models
              .flatMap(({ summary }) =>
                setups.map(setup => {
                  const cell = summary.find(
                    row => row.bug === id && row.setup === setup
                  )!;
                  return `<td>${cell.toolCalls}</td>`;
                })
              )
              .join('')}</tr>`
        )
        .join('')}</tbody>
    </table></div>`;

const runs = models.flatMap(({ results }) => results.runs);
const total = {
  runs: runs.length,
  fixed: runs.filter(run => run.fixed).length,
  repeats: Math.max(...runs.map(run => run.repeat)),
};

const render = (lang: string, t: Copy) => `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${t.title} · lithent</title>
<link rel="stylesheet" href="./style.css" />
</head>
<body>
<main>
  <header><h1>${t.title}</h1><a href="./${t.other.file}" hreflang="${t.other.lang}">${t.other.label}</a></header>
  <p class="lede">${t.lede}</p>
  <img class="send" src="./send.png" alt="${t.sendAlt}" ${sizeOf('send')} />
  <p>${t.handedOver}</p>
${order.map(id => bugOf(t, id)).join('\n')}

  <section id="limits">
    <h2>${t.limitsTitle}</h2>
    ${t
      .limits(total)
      .map(text => `<p>${text}</p>`)
      .join('\n    ')}
    ${callsOf(t)}
    <p>${t.setupsNote}</p>
  </section>

  <section id="try">
    <h2>${t.tryTitle}</h2>
    <p>${t.tryNote}</p>
    <pre><code>git clone --depth 1 https://github.com/superlucky84/lithent.git
cp -r lithent/showcase/ax-demo/app leaf-and-cup
cd leaf-and-cup
npm install
npx axtape connect claude --bridge-url http://127.0.0.1:5173
npm run dev -- --host 127.0.0.1</code></pre>
    <ol>${t.trySteps.map(step => `<li>${step}</li>`).join('')}</ol>
    <p>${t.ownApp}</p>
  </section>

  <footer>${t.footer}</footer>
</main>
</body>
</html>
`;

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const [lang, t] of Object.entries(pages))
  writeFileSync(join(dist, t.file), render(lang, t));
cpSync(join(import.meta.dirname, 'style.css'), join(dist, 'style.css'));
for (const picture of readdirSync(recorded).filter(f => f.endsWith('.png')))
  cpSync(join(recorded, picture), join(dist, basename(picture)));
