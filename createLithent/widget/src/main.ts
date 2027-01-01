/**
 * The bundle entry. Everything this file imports ends up in
 * dist/<package name>.js, and loading that file registers the elements.
 * Define as many elements here as your widget needs; they share one copy
 * of lithent.
 */
import { defineElement } from 'lithent/element';
import { FeedbackWidget } from './FeedbackWidget';
import { feedbackProps } from './feedbackProps';
// Layer 1 design tokens inherited into the shadow root; Layer 2/3 *.scoped.css
// stylesheets are adopted lazily by lithent/element/scoped.
import tokensCss from './tokens.css?inline';

defineElement('feedback-widget', FeedbackWidget, {
  props: feedbackProps,
  styles: [tokensCss],
});
