import { Fragment, h, mount } from 'lithent';
import type { MiddleStateWDom, TagFunction } from 'lithent';
import { routerOf, scriptPayloads } from './context';

export type ScriptsProps = {
  /** CSP nonce applied to all `<script>` and `<link rel="modulepreload">` tags emitted by `<Scripts />`. */
  nonce?: string;
  /** Client entry module URL (overrides `StaticRouterProvider`'s `entry` prop). */
  entry?: string;
  /** Window property name holding serialized hydration data (default `'__lithentRouterState'`). */
  globalName?: string;
  /** Optional `crossOrigin` attribute for module scripts and `modulepreload` links. */
  crossOrigin?: 'anonymous' | 'use-credentials' | '';
};

const DEFAULT_GLOBAL = '__lithentRouterState';

const escapeScriptLiteral = (value: string) =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

/**
 * Renders SSR hydration data, matched route `modulepreload` links, and the
 * client entry module script inside root `Layout`'s `<body>` (RQ-33, DC-41).
 * Returns `null` in the browser so Lithent's `hydration()` preserves the
 * server-rendered script nodes without warnings or re-execution.
 * Tree-shakes to 0B in apps that do not import it.
 */
export const Scripts = /*#__PURE__*/ mount<ScriptsProps>((_renew, props) => {
  const router = routerOf('Scripts');
  const payload = scriptPayloads.get(router);
  if (!payload) return () => null;

  const nonce = props.nonce ?? payload.nonce;
  const entry = props.entry ?? payload.entry;
  const globalName = props.globalName || DEFAULT_GLOBAL;
  const target =
    globalName === DEFAULT_GLOBAL
      ? `window.${DEFAULT_GLOBAL}`
      : `window[${escapeScriptLiteral(globalName)}]`;
  const nonceAttr = nonce ? { nonce } : {};
  const crossOriginAttr =
    props.crossOrigin !== undefined ? { crossorigin: props.crossOrigin } : {};

  const elements: MiddleStateWDom[] = [
    h('script', {
      ...nonceAttr,
      innerHTML: `${target}=${payload.hydration()};`,
    }),
  ];

  for (const href of payload.modules) {
    elements.push(
      h('link', {
        rel: 'modulepreload',
        href,
        ...nonceAttr,
        ...crossOriginAttr,
      })
    );
  }

  if (entry) {
    elements.push(
      h('script', {
        type: 'module',
        src: entry,
        ...nonceAttr,
        ...crossOriginAttr,
      })
    );
  }

  const tree = h(Fragment as unknown as TagFunction, {}, ...elements);
  return () => tree;
});
