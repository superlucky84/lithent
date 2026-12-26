import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Separate entry points also keep the unused sandbox out of native ESM and CJS.
const dist = resolve(import.meta.dirname, '../dist');
for (const [entry, name] of [
  ['runtime', 'sandboxRuntime'],
  ['fpRuntime', 'sandboxFpRuntime'],
]) {
  const code = readFileSync(resolve(dist, name + '.umd.js'), 'utf8');
  const literal = JSON.stringify(code);
  const symbol = name + 'Code';
  const output = (suffix, body) =>
    writeFileSync(resolve(dist, entry + suffix), body + '\n');
  output('.mjs', 'export const ' + symbol + ' = ' + literal + ';');
  output('.cjs', "'use strict';\nexports." + symbol + ' = ' + literal + ';');
  const types = 'export declare const ' + symbol + ': string;';
  output('.d.ts', types);
  output('.d.cts', types);
  console.log(entry, Buffer.byteLength(code), 'bytes');
}
