import type { WDom } from 'lithent';
import './Layout.scoped.css';

export type SpaceToken = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '8';
export type AlignValue = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
export type JustifyValue = 'start' | 'center' | 'end' | 'between' | 'around';
export type GridCols = '1' | '2' | '3' | '4' | 'auto';
export type GridMinWidth = 'sm' | 'md' | 'lg';

export interface StackProps {
  gap?: SpaceToken;
  align?: AlignValue;
  justify?: JustifyValue;
  class?: string;
}

export interface RowProps {
  gap?: SpaceToken;
  align?: AlignValue;
  justify?: JustifyValue;
  wrap?: boolean;
  class?: string;
}

export interface GridProps {
  gap?: SpaceToken;
  cols?: GridCols;
  min?: GridMinWidth;
  align?: AlignValue;
  class?: string;
}

const joinClass = (base: string, extra?: string) =>
  extra ? `${base} ${extra}` : base;

/** Vertical flex layout primitive (DC-12, Layer 2 copy-owned UI). */
export const Stack = (props: StackProps, children: WDom[] = []) => (
  <div
    class={joinClass('stack', props.class)}
    data-gap={props.gap}
    data-align={props.align}
    data-justify={props.justify}
  >
    {children}
  </div>
);

/** Horizontal flex layout primitive (DC-12, Layer 2 copy-owned UI). */
export const Row = (props: RowProps, children: WDom[] = []) => (
  <div
    class={joinClass('row', props.class)}
    data-gap={props.gap}
    data-align={props.align}
    data-justify={props.justify}
    data-wrap={props.wrap ? 'true' : undefined}
  >
    {children}
  </div>
);

/** Responsive CSS Grid layout primitive (DC-12, Layer 2 copy-owned UI). */
export const Grid = (props: GridProps, children: WDom[] = []) => (
  <div
    class={joinClass('grid', props.class)}
    data-gap={props.gap}
    data-cols={props.cols ?? 'auto'}
    data-min={props.min}
    data-align={props.align}
  >
    {children}
  </div>
);
