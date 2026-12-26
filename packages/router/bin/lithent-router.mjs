#!/usr/bin/env node
import { runCli } from '../dist/vite.mjs';

// A plugin of the app's Vite config may keep the process alive: end it once
// everything is written.
const end = code => process.stdout.write('', () => process.exit(code));

runCli(process.argv.slice(2)).then(
  () => end(0),
  error => {
    console.error(error instanceof Error ? error.message : String(error));
    end(1);
  }
);
