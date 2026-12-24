import type { AxTapeV1, SemanticTarget } from '@axtape/core';
import type { LithentAdapterTraceSnapshot } from '@lithent/router/axtape';
import type { LithentRecorderTrace } from '@lithent/router/recorder';
import type { Bug } from '../bugs.ts';

/** One thing that a tape says. `at` counts from the opening of the page, in ms. */
export type Line = { at?: number; isCause?: boolean } & (
  | { kind: 'click'; on: string; isNamed: boolean }
  | { kind: 'input'; into: string; length: number }
  | { kind: 'answer'; path: string; status: number; sentAt: number }
  | { kind: 'scroll'; to: number; height: number }
  | { kind: 'navigation'; to: string }
  | { kind: 'blocked'; destination: string }
  | { kind: 'covered'; target: string; by: string }
  | { kind: 'drawnLast'; component: string; reason: string }
  | { kind: 'calledOff'; ms: number }
);

const nameOf = ({ label, selector }: SemanticTarget) =>
  label ? `“${label}”` : selector.split(' > ').at(-1)!;

const linesOfEvents = ({ events }: AxTapeV1): Line[] =>
  events.flatMap((event): Line[] => {
    const { t: at } = event;
    switch (event.kind) {
      case 'click':
        return [
          {
            at,
            kind: 'click',
            on: nameOf(event.target),
            isNamed: Boolean(event.target.label),
          },
        ];
      case 'input':
        return [
          {
            at,
            kind: 'input',
            into: nameOf(event.target),
            length: event.length,
          },
        ];
      case 'network':
        return [
          {
            at,
            kind: 'answer',
            path: event.path,
            status: event.status!,
            sentAt: at - event.durationMs,
          },
        ];
      case 'scroll':
        return [
          {
            at,
            kind: 'scroll',
            to: event.scrollTop,
            height: event.scrollHeight,
          },
        ];
      case 'nav':
        return [{ at, kind: 'navigation', to: new URL(event.to).pathname }];
      default:
        return [];
    }
  });

/** Marks the lines that point at the cause, and adds what the adapters say. */
const findCause: Record<Bug['id'], (lines: Line[], tape: AxTapeV1) => Line[]> =
  {
    blocker(lines, { adapterTraces }) {
      const { router } = adapterTraces!.lithent as LithentAdapterTraceSnapshot;
      const blocker = router!.blockers.find(({ state }) => state === 'blocked');
      return blocker
        ? [...lines, { kind: 'blocked', destination: blocker.destination! }]
        : lines;
    },
    overlay(lines, { anomalies }) {
      const covered = anomalies.find(({ code }) => code === 'CLICK_OCCLUDED');
      const press = lines.findLast(({ kind }) => kind === 'click');
      if (press) press.isCause = true;
      return covered
        ? [
            ...lines,
            {
              kind: 'covered',
              target: nameOf(covered.target!),
              by: nameOf({ ...covered.blocker!, label: undefined }),
            },
          ]
        : lines;
    },
    scroll(lines, { adapterTraces }) {
      const back = lines.findLastIndex(({ kind }) => kind === 'navigation');
      const places = lines.slice(back).filter(line => line.kind === 'scroll');
      const last = places.at(-1);
      if (!last || places[0]!.to + 100 > last.to) return lines;
      last.isCause = true;
      const { recentRenews } = adapterTraces!
        .lithent as LithentAdapterTraceSnapshot;
      const { component, reason } = recentRenews.at(-1)!;
      return [...lines, { kind: 'drawnLast', component, reason }];
    },
    race(lines, { adapterTraces }) {
      const answers = lines.filter(line => line.kind === 'answer');
      const [second, first] = answers.slice(-2);
      if (!first || !second || first.sentAt > second.sentAt) return lines;
      first.isCause = true;
      const { events } = adapterTraces!.lithent as LithentRecorderTrace;
      const calledOff = events.flatMap((event): Line[] =>
        event.kind === 'loader' && event.result === 'aborted'
          ? [{ kind: 'calledOff', ms: event.ms! }]
          : []
      );
      return [...lines, ...calledOff];
    },
  };

const adapterLines: Line['kind'][] = [
  'blocked',
  'covered',
  'drawnLast',
  'calledOff',
];

/** What a tape says, in order. Throws when nothing in it points at the cause. */
export const linesOf = (bug: Bug['id'], tape: AxTapeV1): Line[] => {
  const lines = findCause[bug](linesOfEvents(tape), tape);
  const last = lines.at(-1)!;
  if (!adapterLines.includes(last.kind))
    throw new Error(`The tape of "${bug}" does not say what is wrong.`);
  last.isCause = true;
  return lines;
};
