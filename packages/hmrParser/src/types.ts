import type MagicString from 'magic-string';
import type { File } from '@babel/types';

export interface BaseTransformOptions {
  code: string;
  boundaryImportSpecifier: string;
  tagFunctionImportSpecifier: string;
  /**
   * Exports another tool takes over in development, left out when a hot
   * update checks whether the module's exports changed (a router's route
   * module exports, such as `loader`). Without them, a new value of such an
   * export reloads the page like any other changed non-component export.
   */
  ignoredExports?: string[];
}

export interface MarkerTransformOptions extends BaseTransformOptions {
  markerRegex: RegExp;
}

export interface BaseAnalysisResult {
  targetExports: string[];
  shouldTransform: boolean;
  importInsertionPos: number;
  blockInsertionPos: number;
  headerSnippet: string;
  ast: File;
}

export interface MarkerAnalysisResult extends BaseAnalysisResult {
  match: RegExpExecArray | null;
}

export interface HmrTransformOptions extends MarkerTransformOptions {}

export interface HmrTransformResult {
  transformed: boolean;
  code: string;
  map: ReturnType<MagicString['generateMap']> | null;
}
