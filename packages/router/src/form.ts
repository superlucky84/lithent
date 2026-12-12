import { getComponentKey, h, mount, mountReadyCallback } from 'lithent';
import type { CompKey, MiddleStateWDom } from 'lithent';
import { submit } from './action';
import {
  currentContext,
  findContext,
  getMountedRouter,
  resolveActionTarget,
  resolveTo,
  routerOf,
  stripActionBasename,
} from './context';
import type { FormEncType, FormMethod } from './router';
import type { To } from './types';

type SubmissionMode =
  | { reloadDocument?: false; method?: FormMethod }
  | { reloadDocument?: boolean; method?: 'get' | 'GET' | 'post' | 'POST' };

export type FormProps = SubmissionMode & {
  action?: To;
  encType?: FormEncType;
  replace?: boolean;
  preventScrollReset?: boolean;
  /** Wrap DOM commit in `document.startViewTransition` when supported (DC-39, #163). */
  viewTransition?: boolean;
  onSubmit?: (event: SubmitEvent) => void;
  [attribute: string]: unknown;
};

/**
 * Progressive-enhancement `<form>` that intercepts submission and routes it
 * through `submit()` (DC-35, #149). Tree-shakes to 0B when unused.
 */
export const Form = /*#__PURE__*/ mount<FormProps>((renew, props, children) => {
  const key = getComponentKey() as CompKey;
  let context = currentContext();
  let fallback = context ? context.router : getMountedRouter();

  if (!context) {
    mountReadyCallback(() => {
      const found = findContext(key);
      if (found) {
        context = found;
        fallback = found.router;
        renew();
      } else if (!fallback) {
        routerOf('Form');
      }
    });
  }

  return () => {
    const router = context ? context.router : fallback;
    if (!router) {
      if (typeof document === 'undefined') routerOf('Form');
      return null;
    }
    const {
      method = 'get',
      action,
      encType,
      replace,
      preventScrollReset,
      viewTransition,
      reloadDocument,
      onSubmit,
      ...rest
    } = props;

    const target = resolveActionTarget(router, context, action, method);
    if (reloadDocument && !/^(get|post)$/i.test(method)) {
      throw new Error('Form reloadDocument only supports GET and POST');
    }
    const htmlMethod = method.toLowerCase() === 'get' ? 'get' : 'post';

    const handleSubmit = (event: SubmitEvent) => {
      if (onSubmit) onSubmit(event);
      if (reloadDocument || event.defaultPrevented) return;
      const form = event.currentTarget as HTMLFormElement;
      const submitter = (event as SubmitEvent).submitter || null;
      const formTarget =
        submitter?.getAttribute('formtarget') ||
        (rest.target as string | undefined);
      if (formTarget && formTarget !== '_self') return;
      event.preventDefault();
      const submitterMethod =
        (submitter?.getAttribute('formmethod') as FormMethod | null) || method;
      const submitterAction = submitter?.getAttribute('formaction');
      const submitterEncType =
        (submitter?.getAttribute('formenctype') as FormEncType | null) ||
        encType;
      const resolvedAction =
        submitterAction != null
          ? resolveTo(
              router,
              context,
              stripActionBasename(submitterAction, router.basename)
            )
          : resolveActionTarget(router, context, action, submitterMethod);

      submit(router, form, {
        method: submitterMethod,
        action: resolvedAction,
        encType: submitterEncType,
        replace,
        preventScrollReset,
        viewTransition,
        submitter,
      });
    };

    return h(
      'form',
      {
        ...rest,
        method: htmlMethod,
        action: router.createHref(target),
        ...(encType ? { enctype: encType } : null),
        onSubmit: handleSubmit,
      },
      ...(children as MiddleStateWDom[])
    );
  };
});
