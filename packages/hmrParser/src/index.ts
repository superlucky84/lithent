import { transformWithMarker } from './markerParse';
import { transformWithoutMarker } from './noMarkerParse';
import { analyzeMarker, analyzeNoMarker, shouldSkipTransform } from './shared';
import type {
  MarkerTransformOptions,
  BaseTransformOptions,
  HmrTransformResult,
} from './types';

export const transformWithHmr = (
  options: MarkerTransformOptions
): HmrTransformResult => {
  const markerResult = transformWithMarker(options);
  if (markerResult.transformed) {
    return markerResult;
  }

  const baseOptions: BaseTransformOptions = {
    code: options.code,
    boundaryImportSpecifier: options.boundaryImportSpecifier,
    tagFunctionImportSpecifier: options.tagFunctionImportSpecifier,
    ignoredExports: options.ignoredExports,
  };

  return transformWithoutMarker(baseOptions);
};

export { analyzeMarker, analyzeNoMarker, shouldSkipTransform };
export { transformWithMarker, transformWithoutMarker };
export type {
  MarkerTransformOptions,
  BaseTransformOptions,
  HmrTransformResult,
} from './types';
