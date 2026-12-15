#!/usr/bin/env node
import { main } from '../cli/run.ts';
import { defaultDeps } from '../http.ts';

// A reader that closes early, as in `market-axi ... | head`, is a normal end.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

const code = await main(process.argv.slice(2), {
  stdout: (text) => {
    process.stdout.write(text);
  },
  env: process.env,
  now: () => new Date(),
  http: defaultDeps,
});

// Node's environment-proxy dispatcher can keep a CONNECT socket alive after
// fetch has finished. This is a one-command process: once stdout has drained,
// exit to release it. Never end stdout: it may be a socket the caller's shell
// also writes to.
process.stdout.write('', () => process.exit(code));
