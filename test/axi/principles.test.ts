// The ten AXI principles (axi.md, and the stricter Comis reading), checked
// against the real binary as a separate process. Set MARKET_AXI_BIN=dist to
// check the built package instead of the source.

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { decode } from '@toon-format/toon';
import { COMMANDS } from '../../src/cli/run.ts';
import { startFake } from '../fake/yahoo-fake.ts';
import { fakeEnv, runBinary } from '../helpers.ts';

let fake: Awaited<ReturnType<typeof startFake>>;
let env: Record<string, string>;
const run = (...args: string[]) => runBinary(args, env);

before(async () => {
  fake = await startFake();
  env = fakeEnv(fake.url);
});
after(() => fake.close());

function body(text: string): Record<string, unknown> {
  return decode(text) as Record<string, unknown>;
}

function helpLines(text: string): string[] {
  const m = /^help\[(\d+)\]:\n((?: {2}- .*\n)*)$/m.exec(text);
  if (!m) {
    assert.doesNotMatch(text, /^help\[/m, 'a help footer is a TOON list');
    return [];
  }
  const raw = (m[2] ?? '').split('\n').filter(Boolean);
  assert.equal(raw.length, Number(m[1]), 'help[n] counts its lines');
  const hints = body(text).help;
  assert.ok(Array.isArray(hints), 'help decodes as a list');
  assert.equal(hints.length, raw.length);
  return hints.map(String);
}

const LISTS: string[][] = [
  ['quote', 'AAPL', 'TEVA.TA', 'VOD.L'],
  ['history', 'AAPL'],
  ['dividends', 'AAPL'],
  ['analysts', 'AAPL'],
  ['holders', 'AAPL'],
  ['insiders', 'AAPL'],
  ['options', 'AAPL'],
  ['search', 'teva'],
  ['news', 'AAPL'],
  ['screen'],
  ['screen', 'day_gainers'],
  ['trending'],
  ['markets'],
];
const DETAILS: string[][] = [
  ['profile', 'AAPL'],
  ['stats', 'TEVA.TA'],
  ['earnings', 'AAPL'],
];

describe('AXI principles', () => {
  it('1. output is TOON from the official encoder, on stdout only', async () => {
    for (const args of [[], ...LISTS, ...DETAILS, ['financials', 'AAPL']]) {
      const r = await run(...args);
      assert.equal(r.code, 0, `${args.join(' ')}: ${r.stdout}`);
      assert.equal(r.stderr, '', args.join(' '));
      assert.doesNotThrow(() => body(r.stdout), args.join(' '));
    }
  });

  it('1b. every output decodes as one TOON document: lists, help, usage and errors', async () => {
    let footers = 0;
    for (const args of [
      [],
      ['--help'],
      ...COMMANDS.filter((c) => c.name).map((c) => [c.name, '--help']),
      ...LISTS,
      ...DETAILS,
      ['quote', 'NOSUCH'],
      ['quote'],
      ['quote', '--bogus'],
      ['frobnicate'],
      ['history', 'AAPL', '--range', '1y', '--interval', '1m'],
    ]) {
      const r = await run(...args);
      let doc: Record<string, unknown> = {};
      assert.doesNotThrow(() => {
        doc = body(r.stdout);
      }, args.join(' '));
      if (/^help\[/m.test(r.stdout)) {
        footers++;
        assert.deepEqual(doc.help, helpLines(r.stdout), args.join(' '));
      }
    }
    assert.ok(footers >= LISTS.length, `${footers} help footers`);
  });

  it('2. list rows carry three to five fields by default', async () => {
    for (const args of LISTS) {
      const doc = body((await run(...args)).stdout);
      const key = Object.keys(doc).findLast(
        (k) => Array.isArray(doc[k]) && k !== 'help',
      ) as string;
      const rows = doc[key] as Record<string, unknown>[];
      assert.ok(rows.length > 0, `${args.join(' ')}: no rows`);
      for (const row of rows) {
        const n = Object.keys(row).length;
        assert.ok(n >= 3 && n <= 5, `${args.join(' ')}: ${n} fields in ${key}`);
      }
    }
  });

  it('3. long text is cut with its size and a --full hint', async () => {
    const r = await run('profile', 'AAPL');
    assert.match(
      r.stdout,
      / … \(truncated, \d+ code points total; use --full to see all\)/,
    );
    const full = await run('profile', 'AAPL', '--full');
    assert.doesNotMatch(full.stdout, /truncated/);
  });

  it('4. every list states its count, and partial answers say how many', async () => {
    for (const args of LISTS) {
      const doc = body((await run(...args)).stdout);
      assert.match(String(doc.summary), /^(0|[1-9][0-9]*) /, args.join(' '));
    }
    const partial = await run('history', 'AAPL', '--limit', '3');
    assert.match(
      String(body(partial.stdout).summary),
      /^3 of \d+ bars, the latest$/,
    );
  });

  it('5. an empty answer is stated, not blank', async () => {
    const r = await run('search', 'zzzz-nothing');
    assert.equal(r.code, 0);
    assert.equal(body(r.stdout).summary, '0 matches for "zzzz-nothing"');
    const f = await run('financials', 'TEVA.TA', '--statement', 'cash');
    assert.equal(f.code, 0);
    assert.match(String(body(f.stdout).summary), /^0 cash items/);
  });

  it('6. errors are structured records on stdout: message, code, usage', async () => {
    for (const args of [
      ['quote', 'NOSUCH'],
      ['quote'],
      ['quote', '--bogus'],
      ['history', 'NOSUCH'],
      ['stats', 'NOSUCH'],
      ['options', 'TEVA.TA'],
      ['history', 'AAPL', '--range', '1y', '--interval', '1m'],
    ]) {
      const r = await run(...args);
      assert.equal(r.stderr, '', args.join(' '));
      const doc = body(r.stdout);
      assert.deepEqual(
        Object.keys(doc).slice(0, 3),
        ['message', 'code', 'usage'],
        args.join(' '),
      );
      assert.match(String(doc.code), /^[a-z][a-z_]*$/);
      assert.doesNotMatch(r.stdout, /\n\s+at\s|ECONN|test-cookie|testCrumb01/);
    }
  });

  it('7. exit codes are 0, 1 and 2', async () => {
    assert.equal((await run('quote', 'AAPL')).code, 0);
    assert.equal((await run('quote', 'NOSUCH')).code, 1);
    assert.equal((await run('history', 'AAPL', '--limit', 'x')).code, 2);
    assert.equal((await run('frobnicate')).code, 2);
  });

  it('8. the home view shows live data with no arguments', async () => {
    const doc = body((await run()).stdout);
    assert.match(String(doc.summary), /^\d+ US market figures$/);
    assert.match(String(doc.bin), /market-axi/);
    assert.match(
      String(doc.description),
      /^Read market data from Yahoo Finance/,
    );
    assert.ok(Array.isArray(doc.markets) && doc.markets.length > 5);
  });

  it('9. lists end with one to three runnable next steps; detail views with none', async () => {
    for (const args of [[], ...LISTS]) {
      const lines = helpLines((await run(...args)).stdout);
      assert.ok(
        lines.length >= 1 && lines.length <= 3,
        `${args.join(' ')}: ${lines.length}`,
      );
      for (const line of lines)
        assert.match(line, /^(Run `market-axi[ `]|Read )/, line);
    }
    for (const args of DETAILS)
      assert.deepEqual(
        helpLines((await run(...args)).stdout),
        [],
        args.join(' '),
      );
  });

  it('10. every command has a short --help from the one command table', async () => {
    for (const spec of COMMANDS) {
      const r = await runBinary([...(spec.name ? [spec.name] : []), '--help'], {
        HOME: '/nonexistent',
      });
      assert.equal(r.code, 0, spec.name);
      const cap = spec.name ? 1500 : 2500;
      assert.ok(
        r.stdout.length < cap,
        `${spec.name || '(overview)'}: ${r.stdout.length}`,
      );
      assert.match(r.stdout, /^(command|description): /);
    }
  });

  it('refuses unknown flags by name and never echoes their values', async () => {
    const r = await run('quote', 'AAPL', '--password=hunter2');
    assert.equal(r.code, 2);
    assert.match(r.stdout, /Unknown flag --password/);
    assert.doesNotMatch(r.stdout, /hunter2/);
  });

  it('fits default output in 4,000 UTF-16 units', async () => {
    for (const args of [
      [],
      ...LISTS,
      ...DETAILS,
      [
        'history',
        'AAPL',
        '--limit',
        '5000',
        '--fields',
        'date,open,high,low,close',
      ],
      ['options', 'AAPL', '--all'],
      ['analysts', 'AAPL', '--limit', '100'],
      ['financials', 'AAPL'],
    ]) {
      const r = await run(...args);
      assert.ok(
        r.stdout.length <= 4000,
        `${args.join(' ')}: ${r.stdout.length}`,
      );
    }
  });

  it('escapes hidden bidirectional controls in values', async () => {
    const r = await run('news', 'AAPL');
    assert.doesNotMatch(r.stdout, /\u202e/);
    const titles = (body(r.stdout).headlines as Record<string, unknown>[]).map(
      (h) => h.title,
    );
    assert.ok(titles.includes('Example\\u202e headline with a hidden control'));
    const m = await run('markets');
    assert.doesNotMatch(m.stdout, /\u202e/);
  });

  it('never prompts: commands finish with stdin closed', async () => {
    assert.equal((await run('markets')).code, 0);
  });
});
