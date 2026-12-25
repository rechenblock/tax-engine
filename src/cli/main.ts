#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { run } from './run.js';

const { code, out, err } = run(process.argv.slice(2), { read: (path) => readFileSync(path === '-' ? 0 : path, 'utf8') });
if (err) process.stderr.write(`${err}\n`);
if (out) process.stdout.write(out);
process.exitCode = code;
