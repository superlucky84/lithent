import MagicString from 'magic-string';
import { createHmrBootstrapBlock } from './strings';
import type { BaseTransformOptions, HmrTransformResult } from './types';
import { analyzeNoMarker } from './shared';
import { stitchComponentRegistration } from './transform/componentRegister';
import { wrapRenderCalls } from './transform/renderGuard';
import { collectComponentMounts } from './utils/ast/componentCollector';
import { createExportSnapshot } from './transform/exportSnapshot';

export const transformWithoutMarker = (
  options: BaseTransformOptions
): HmrTransformResult => {
  const analysis = analyzeNoMarker(options);
  const {
    targetExports,
    shouldTransform,
    importInsertionPos,
    blockInsertionPos,
    headerSnippet,
    ast,
  } = analysis;

  if (!shouldTransform) {
    return { transformed: false, code: options.code, map: null };
  }

  const mounts = collectComponentMounts(
    ast,
    options.code,
    options.tagFunctionImportSpecifier
  );
  const componentNames = Array.from(
    new Set(
      mounts
        .map(mount => mount.componentName)
        .filter((name): name is string => !!name)
    )
  );

  const ms = new MagicString(options.code);
  if (mounts.length)
    wrapRenderCalls(ms, ast, options.code, options.tagFunctionImportSpecifier);
  const hoisted = stitchComponentRegistration(
    ms,
    mounts,
    options.code,
    importInsertionPos
  );
  const transformBlock = createHmrBootstrapBlock(
    targetExports,
    componentNames,
    options.ignoredExports
  ).trimStart();

  const blockPrecedingChar =
    blockInsertionPos > 0 ? options.code[blockInsertionPos - 1] : undefined;
  const needsLeadingNewlineForBlock =
    blockInsertionPos > 0 && blockPrecedingChar !== '\n';
  const blockSnippet = `${needsLeadingNewlineForBlock ? '\n' : ''}${transformBlock}\n${hoisted}\n\n`;

  if (!headerSnippet && !blockSnippet.trim().length) {
    return { transformed: false, code: options.code, map: null };
  }

  if (headerSnippet) {
    if (blockInsertionPos === importInsertionPos) {
      ms.appendLeft(importInsertionPos, `${headerSnippet}${blockSnippet}`);
    } else {
      ms.appendLeft(importInsertionPos, headerSnippet);
      ms.appendLeft(blockInsertionPos, blockSnippet);
    }
  } else {
    ms.appendLeft(blockInsertionPos, blockSnippet);
  }

  ms.append(createExportSnapshot(ast, mounts));

  return {
    transformed: true,
    code: ms.toString(),
    map: ms.generateMap({ hires: true }),
  };
};
