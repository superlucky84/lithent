#!/usr/bin/env node
import { runTypegenCli } from '../dist/vite.mjs';

runTypegenCli(process.argv.slice(2)).catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
