import { emit } from 'lithent/element';
import type { ElementProps } from 'lithent/element';
import { pipe } from 'fp-pack';
import {
  component,
  render,
  withActions,
  withDerived,
  withEffect,
  withGuard,
  withState,
} from '@lithent/fp';
// Type-only: this file exports nothing but the component, which is what
// lets the dev server swap it in place when you edit it.
import type {
  feedbackProps,
  FeedbackRateDetail,
  FeedbackSubmitDetail,
} from './feedbackProps';
import { Stack } from './ui';
import './FeedbackWidget.scoped.css';

type Props = ElementProps<typeof feedbackProps>;

const defaultLabels = {
  question: 'How was this page?',
  ratings: ['Very bad', 'Bad', 'Okay', 'Good', 'Very good'],
  placeholder: 'Anything we could do better? (optional)',
  send: 'Send',
  thanks: 'Thanks for your feedback!',
  again: 'Send another',
};

type Labels = typeof defaultLabels;

const faces = ['😞', '🙁', '😐', '🙂', '😍'];

/**
 * A feedback card: pick a face, optionally add a comment, send.
 *
 * Authored with the Lithent 2.0 Pipeline (`@lithent/fp`) and 3-Layer CSS:
 * State -> Derived -> Actions -> Effect -> Guard -> Render.
 */
export const FeedbackWidget = component<Props>(init => {
  let prevPageId = init.props().pageId;

  return pipe(
    init,
    withState('rating', 0),
    withState('comment', ''),
    withState('sent', false),
    withDerived('text', c => ({
      ...defaultLabels,
      ...(c.props().labels as Partial<Labels> | undefined),
    })),
    withDerived('question', c => c.props().question || c.text.v.question),
    withActions(c => ({
      reset: () => {
        c.rating.v = 0;
        c.comment.v = '';
        c.sent.v = false;
      },
      rate: (value: number) => {
        c.rating.v = value;
        const detail: FeedbackRateDetail = {
          pageId: c.props().pageId,
          rating: value,
        };
        emit(c.props().host, 'feedback-rate', detail);
      },
      setComment: (value: string) => {
        c.comment.v = value;
      },
      submit: (event: Event) => {
        event.preventDefault();
        const detail: FeedbackSubmitDetail = {
          pageId: c.props().pageId,
          rating: c.rating.v,
          comment: c.comment.v.trim(),
        };
        // `emit` returns false when the page called `event.preventDefault()`,
        // for example because saving the feedback failed. Keep the form then.
        if (emit(c.props().host, 'feedback-submit', detail)) {
          c.sent.v = true;
        }
      },
    })),
    // A single-page app moves to another page by changing `page-id`:
    // start over for the new page.
    withEffect(
      c => {
        const nextPageId = c.props().pageId;
        if (nextPageId !== prevPageId) {
          prevPageId = nextPageId;
          c.actions.reset();
        }
      },
      c => [c.props().pageId]
    ),
    withGuard(
      c => c.sent.v,
      c => (
        <section part="card" class="card" role="status">
          <Stack gap="3">
            <p class="thanks">{c.text.v.thanks}</p>
            <button type="button" class="again" onClick={c.actions.reset}>
              {c.text.v.again}
            </button>
          </Stack>
        </section>
      )
    ),
    render(c => (
      <form part="card" class="card" onSubmit={c.actions.submit}>
        <Stack gap="3">
          <p class="question">{c.question.v}</p>
          <div class="faces" role="group" aria-label={c.question.v}>
            {faces.map((face, index) => (
              <button
                key={face}
                type="button"
                class="face"
                aria-pressed={c.rating.v === index + 1 ? 'true' : 'false'}
                aria-label={c.text.v.ratings[index]}
                title={c.text.v.ratings[index]}
                onClick={() => c.actions.rate(index + 1)}
              >
                {face}
              </button>
            ))}
          </div>
          {c.rating.v > 0 ? (
            <div class="details">
              <textarea
                rows={3}
                maxLength={500}
                placeholder={c.text.v.placeholder}
                aria-label={c.text.v.placeholder}
                value={c.comment.v}
                onInput={(event: Event) =>
                  c.actions.setComment(
                    (event.target as HTMLTextAreaElement).value
                  )
                }
              />
              <button type="submit" part="send" class="send">
                {c.text.v.send}
              </button>
            </div>
          ) : null}
        </Stack>
        <slot name="footer" />
      </form>
    ))
  );
});
