/**
 * What every version takes from the create-lithent widget template, so the
 * four widgets share one contract and one stylesheet rather than copies:
 * the props declaration, the event detail types and the CSS.
 */
export { feedbackProps } from '../../../../createLithent/widget/src/feedbackProps';
export type {
  FeedbackRateDetail,
  FeedbackSubmitDetail,
} from '../../../../createLithent/widget/src/feedbackProps';
import tokensCss from '../../../../createLithent/widget/src/tokens.css?inline';
import widgetCss from '../../../../createLithent/widget/src/FeedbackWidget.scoped.css?inline';

export const styles = `${tokensCss}\n${widgetCss}`;
