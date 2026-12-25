import type { AxTapeV1, LayoutAnomaly, SemanticTarget } from '@axtape/core';
import type { LithentAdapterTraceSnapshot } from '@lithent/router/axtape';
import type { LithentRecorderTrace } from '@lithent/router/recorder';
import type { Bug } from '../bugs.ts';

/**
 * One thing that a tape says. `at` counts from the start of the tape, in ms.
 * What was so when the tape was sent has none.
 */
export type Line = { at?: number; isCause?: boolean } & (
  | { kind: 'click'; on: string; isNamed: boolean }
  | { kind: 'input'; into: string; length: number }
  | { kind: 'answer'; path: string; status: number; sentAt: number }
  | { kind: 'scroll'; to: number; height: number }
  | { kind: 'navigation'; to: string }
  | { kind: 'blocked'; destination: string }
  | { kind: 'covered'; target: string; by: string }
  | { kind: 'drawn'; component: string; reason: string }
  | { kind: 'calledOff'; sentAt: number }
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

const isScroll = (line: Line) => line.kind === 'scroll';

/** Marks the lines that point at the cause, and adds what the adapters say. */
const findCause: Record<
  Bug['id'],
  (lines: Line[], tape: AxTapeV1) => Line[] | undefined
> = {
  blocker(lines, { adapterTraces }) {
    const { router } = adapterTraces!.lithent as LithentAdapterTraceSnapshot;
    const blocker = router!.blockers.find(({ state }) => state === 'blocked');
    return (
      blocker && [
        ...lines,
        {
          kind: 'blocked',
          destination: blocker.destination!,
          isCause: true,
        },
      ]
    );
  },
  overlay(lines, { anomalies }) {
    const press = lines.findLast(line => line.kind === 'click');
    const nameOfBlocker = ({ blocker }: LayoutAnomaly) =>
      blocker && nameOf({ ...blocker, label: undefined });
    const covered = anomalies.find(
      anomaly =>
        anomaly.code === 'CLICK_OCCLUDED' &&
        nameOfBlocker(anomaly) === press?.on
    );
    if (!covered || !press) return;
    press.isCause = true;
    const by = press.on;
    const target = nameOf(covered.target!);
    return [...lines, { kind: 'covered', target, by, isCause: true }];
  },
  scroll(lines, { adapterTraces }) {
    const press = lines.findLastIndex(({ kind }) => kind === 'click');
    const back = lines.findLast(({ kind }) => kind === 'navigation');
    const left = lines.slice(0, press).findLast(isScroll);
    const found = lines.slice(press).findLast(isScroll);
    if (!back || !left || !found || found.to < left.to + 100) return;
    found.isCause = true;
    const { recentRenews } = adapterTraces!
      .lithent as LithentAdapterTraceSnapshot;
    const { t: at, component, reason } = recentRenews.at(-1)!;
    return at > back.at! && at < found.at!
      ? [...lines, { at, kind: 'drawn', component, reason, isCause: true }]
      : undefined;
  },
  race(lines, { adapterTraces, startedAt }) {
    const answers = lines.filter(line => line.kind === 'answer');
    const [second, first] = answers.slice(-2);
    const { events } = adapterTraces!.lithent as LithentRecorderTrace;
    // The second navigation replaced the first one, with its request.
    const replaced = events
      .filter(event => event.kind === 'navigation')
      .findLast(({ result }) => result === 'replaced');
    if (!first || !second || first.sentAt > second.sentAt || !replaced) return;
    first.isCause = true;
    return [
      ...lines,
      {
        at: replaced.at + replaced.ms! - Date.parse(startedAt!),
        kind: 'calledOff',
        sentAt: first.sentAt,
        isCause: true,
      },
    ];
  },
};

/** What a tape says, in order. Throws when nothing in it points at the cause. */
export const linesOf = (bug: Bug['id'], tape: AxTapeV1): Line[] => {
  const lines = findCause[bug](linesOfEvents(tape), tape);
  if (!lines)
    throw new Error(`The tape of "${bug}" does not say what is wrong.`);
  return lines.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
};
