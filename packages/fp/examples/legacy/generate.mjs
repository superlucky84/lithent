import { readFileSync } from 'node:fs';
import { prompt, generate } from './adapter.mjs';
const [path, proposal] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const tape = read(path);
process.stdout.write(
  proposal ? generate(tape, read(proposal)) : prompt(tape) + '\n'
);
