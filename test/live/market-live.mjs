// The live test: every command against the real Yahoo Finance, one at a time,
// with checks on what came back. It runs the built CLI (npm run build first),
// or the source with --source. Through a proxy, set HTTPS_PROXY and
// NODE_USE_ENV_PROXY=1, plus NODE_EXTRA_CA_CERTS for an intercepting proxy.
//
//   npm run live                 # every case
//   npm run live -- --only quote # cases whose name starts with "quote"
//
// A report is written to test/live/reports/ (not committed). Exit 1 when any
// case fails. It sends about 45 requests, spaced a second apart.

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decode } from '@toon-format/toon';

const args = process.argv.slice(2);
const source = args.includes('--source');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';
const BIN = new URL(
  source ? '../../src/bin/market-axi.ts' : '../../dist/bin/market-axi.js',
  import.meta.url,
).pathname;
const cache = mkdtempSync(join(tmpdir(), 'market-axi-live-'));
const csv = join(cache, 'aapl.csv');
const env = {
  ...process.env,
  XDG_CACHE_HOME: cache,
  MARKET_AXI_ORIGIN: '',
};
delete env.MARKET_AXI_ORIGIN;

function run(argv) {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = execFile(
      process.execPath,
      [BIN, ...argv],
      { env, timeout: 60_000 },
      (error, stdout, stderr) =>
        resolve({
          code: error ? Number(error.code ?? 1) : 0,
          stdout,
          stderr,
          ms: Math.round(performance.now() - started),
        }),
    );
    child.stdin?.end();
  });
}

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const rowsOf = (d, key) => (Array.isArray(d[key]) ? d[key] : []);
const bySymbol = (d) =>
  Object.fromEntries(rowsOf(d, 'quotes').map((q) => [q.symbol, q]));
const ok = (cond, note) => {
  if (!cond) throw new Error(note);
};
let secondExpiry = '';

/** Each case: name, argv, the exit code it expects, and a check on the decoded output. */
const CASES = [
  [
    'home',
    [],
    0,
    (d) =>
      ok(
        // Outside US trading hours Yahoo lists the S&P 500 future instead.
        rowsOf(d, 'markets').some((m) => ['^GSPC', 'ES=F'].includes(m.symbol)),
        'no ^GSPC or ES=F',
      ),
  ],
  [
    'check fresh',
    ['check'],
    0,
    (d) => {
      ok(d.summary === '5 of 5 steps passed', d.summary);
      ok(
        d.requests === 7,
        `a fresh check takes cookie and crumb too: ${d.requests} requests`,
      );
    },
  ],
  [
    'check reuses the session',
    ['check'],
    0,
    (d) =>
      ok(
        d.requests === 5,
        `the saved session should be reused: ${d.requests} requests`,
      ),
  ],
  [
    'quote seven markets',
    [
      'quote',
      'AAPL',
      'MSFT',
      'TEVA.TA',
      '^TA125.TA',
      'ILS=X',
      'BTC-USD',
      'VOD.L',
    ],
    0,
    (d) => {
      const q = bySymbol(d);
      ok(Object.keys(q).length === 7, `${Object.keys(q).length} of 7 found`);
      ok(
        q['TEVA.TA'].currency === 'ILS' && q['TEVA.TA'].price < 2000,
        'TEVA.TA not in shekels',
      );
      ok(
        q['VOD.L'].currency === 'GBP' && q['VOD.L'].price < 50,
        'VOD.L not in pounds',
      );
      ok(/[+-]\d\d:\d\d$/.test(q.AAPL.time), 'time without offset');
    },
  ],
  [
    'quote cross-currency PE',
    [
      'quote',
      'TEVA.TA',
      'AAPL',
      '--fields',
      'symbol,pe,eps,eps_currency,market_cap',
    ],
    0,
    (d) => {
      const q = bySymbol(d);
      ok(q['TEVA.TA'].pe === null, 'a mixed-currency PE was shown');
      ok(typeof q.AAPL.pe === 'number', 'no AAPL PE');
    },
  ],
  [
    'quote unknown',
    ['quote', 'NOSUCHSYM123'],
    1,
    (d) => ok(d.code === 'not_found', d.code),
  ],
  [
    'history 1y',
    ['history', 'AAPL', '--range', '1y'],
    0,
    (d) => {
      ok(/of (2[0-9]{2}) bars/.test(d.summary), d.summary);
      ok(typeof d.period_change_pct === 'number', 'no period change');
    },
  ],
  [
    'history Tel Aviv monthly',
    ['history', 'TEVA.TA', '--range', '5y', '--interval', '1mo'],
    0,
    (d) =>
      ok(
        d.currency === 'ILS' && d.last_close < 2000,
        `${d.currency} ${d.last_close}`,
      ),
  ],
  [
    'history intraday',
    ['history', 'AAPL', '--range', '5d', '--interval', '15m', '--limit', '5'],
    0,
    (d) =>
      ok(
        rowsOf(d, 'bars').every((b) => /T\d\d:\d\d[+-]/.test(b.date)),
        'intraday times',
      ),
  ],
  [
    'history dates',
    ['history', 'MSFT', '--from', daysAgo(40), '--to', daysAgo(10)],
    0,
    (d) =>
      ok(
        d.first >= daysAgo(40) && d.last <= daysAgo(10),
        `${d.first} to ${d.last}`,
      ),
  ],
  [
    'history 1m refused',
    ['history', 'AAPL', '--range', '1y', '--interval', '1m'],
    1,
    (d) => ok(d.code === 'rejected', d.code),
  ],
  [
    'history export',
    ['history', 'AAPL', '--range', '1y', '--out', csv],
    0,
    (d) => {
      const lines = readFileSync(csv, 'utf8').trim().split('\n');
      ok(lines.length - 1 === d.rows && d.rows > 200, `${d.rows} rows`);
    },
  ],
  [
    'history unknown',
    ['history', 'NOSUCHSYM123'],
    1,
    (d) => ok(d.code === 'not_found', d.code),
  ],
  [
    'dividends',
    ['dividends', 'AAPL', '--range', '5y'],
    0,
    (d) =>
      ok(
        rowsOf(d, 'events').filter((e) => e.kind === 'dividend').length >= 15 &&
          d.last_12_months > 0,
        d.summary,
      ),
  ],
  [
    'profile',
    ['profile', 'AAPL'],
    0,
    (d) => ok(d.sector === 'Technology', d.sector),
  ],
  [
    'profile Tel Aviv',
    ['profile', 'TEVA.TA'],
    0,
    (d) => ok(Boolean(d.sector), 'no sector'),
  ],
  [
    'stats',
    ['stats', 'AAPL'],
    0,
    (d) => {
      ok(typeof d.valuation?.pe === 'number', 'no PE');
      ok(typeof d.analysts?.target_mean === 'number', 'no target');
    },
  ],
  [
    'stats Tel Aviv',
    ['stats', 'TEVA.TA'],
    0,
    (d) => {
      ok(d.price?.currency === 'ILS', d.price?.currency);
      ok(/statements in USD/.test(d.valuation?.note ?? ''), 'no currency note');
    },
  ],
  [
    'financials income',
    ['financials', 'AAPL'],
    0,
    (d) => {
      const items = rowsOf(d, 'items');
      ok(items[0]?.item === 'Total revenue', items[0]?.item);
      ok(Object.keys(items[0]).length === 5, 'four periods');
    },
  ],
  [
    'financials balance quarterly',
    ['financials', 'MSFT', '--statement', 'balance', '--quarterly'],
    0,
    (d) => ok(rowsOf(d, 'items').length >= 8, d.summary),
  ],
  [
    'financials cash',
    ['financials', 'TEVA.TA', '--statement', 'cash'],
    0,
    (d) =>
      ok(
        rowsOf(d, 'items').length >= 5 && d.currency === 'USD',
        `${d.summary} ${d.currency}`,
      ),
  ],
  [
    'earnings',
    ['earnings', 'AAPL'],
    0,
    (d) => {
      ok(Boolean(d.next?.date), 'no next date');
      ok(rowsOf(d, 'history').length >= 3, 'history');
    },
  ],
  [
    'analysts',
    ['analysts', 'AAPL'],
    0,
    (d) => {
      ok(rowsOf(d, 'changes').length >= 1, 'no changes');
      ok(
        d.latest_change >= daysAgo(120),
        `analyst data may be frozen: latest ${d.latest_change}`,
      );
    },
  ],
  [
    'holders',
    ['holders', 'AAPL'],
    0,
    (d) => ok(rowsOf(d, 'institutions').length >= 5, d.summary),
  ],
  [
    'holders funds',
    ['holders', 'AAPL', '--funds'],
    0,
    (d) => ok(rowsOf(d, 'funds').length >= 5, d.summary),
  ],
  [
    'insiders',
    ['insiders', 'AAPL'],
    0,
    (d) => ok(rowsOf(d, 'transactions').length >= 1, d.summary),
  ],
  [
    'options',
    ['options', 'SPY'],
    0,
    (d) => {
      ok(rowsOf(d, 'contracts').length === 12, d.summary);
      secondExpiry = String(d.expiries).split(': ')[1]?.split(', ')[1] ?? '';
    },
  ],
  [
    'options second expiry',
    () => ['options', 'SPY', '--expiry', secondExpiry, '--side', 'puts'],
    0,
    (d) =>
      ok(
        d.expiry === secondExpiry &&
          rowsOf(d, 'contracts').every((c) => c.side === 'put'),
        d.summary,
      ),
  ],
  [
    'options none',
    ['options', 'TEVA.TA'],
    1,
    (d) => ok(d.code === 'no_data', d.code),
  ],
  [
    'search',
    ['search', 'teva'],
    0,
    (d) =>
      ok(
        rowsOf(d, 'matches').some((m) => m.symbol === 'TEVA.TA'),
        'no TEVA.TA',
      ),
  ],
  [
    'news',
    ['news', 'AAPL'],
    0,
    (d) => ok(rowsOf(d, 'headlines').length >= 1, d.summary),
  ],
  [
    'screen list',
    ['screen'],
    0,
    (d) => ok(rowsOf(d, 'screens').length === 20, d.summary),
  ],
  [
    'screen gainers',
    ['screen', 'day_gainers'],
    0,
    (d) => ok(rowsOf(d, 'quotes').length >= 1, d.summary),
  ],
  [
    'screen actives',
    ['screen', 'most_actives', '--limit', '5'],
    0,
    (d) => {
      const prices = rowsOf(d, 'quotes').map((q) => q.price);
      ok(prices.length === 5, d.summary);
      ok(/^\d{4}-\d{2}-\d{2}T/.test(String(d.as_of)), `as_of ${d.as_of}`);
      ok(
        prices.every((p) => p < 1 || Number(p.toFixed(4)) === p),
        `more than four decimals: ${prices}`,
      );
    },
  ],
  [
    'trending',
    ['trending'],
    0,
    (d) => ok(rowsOf(d, 'trending').length >= 1, d.summary),
  ],
  [
    'markets GB',
    ['markets', '--region', 'GB'],
    0,
    (d) => ok(rowsOf(d, 'markets').length >= 3, d.summary),
  ],
];

const results = [];
for (const [name, argvOrFn, expect, check] of CASES) {
  if (only && !name.startsWith(only)) continue;
  const argv = typeof argvOrFn === 'function' ? argvOrFn() : argvOrFn;
  const r = await run(argv);
  let note = '';
  let pass = r.code === expect && r.stderr === '';
  if (r.code !== expect)
    note = `exit ${r.code}, expected ${expect}: ${r.stdout.slice(0, 160)}`;
  else if (r.stderr) note = `stderr: ${r.stderr.slice(0, 120)}`;
  else {
    try {
      check(decode(r.stdout));
    } catch (error) {
      pass = false;
      note = error.message;
    }
  }
  if (r.stdout.length > 4000) {
    pass = false;
    note = `output ${r.stdout.length} units`;
  }
  results.push({
    case: name,
    command: `market-axi ${argv.join(' ')}`,
    result: pass ? 'pass' : 'fail',
    ms: r.ms,
    note,
  });
  await new Promise((s) => setTimeout(s, 1000));
}
const failed = results.filter((r) => r.result !== 'pass');
const report = {
  summary: `${results.length - failed.length} of ${results.length} cases passed`,
  date: today,
  proxy: process.env.HTTPS_PROXY ? 'yes' : 'no',
  node: process.version,
  cases: results.map(({ case: c, result, ms, note }) => ({
    case: c,
    result,
    ms,
    note,
  })),
};
mkdirSync(new URL('./reports/', import.meta.url), { recursive: true });
writeFileSync(
  new URL(
    `./reports/live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    import.meta.url,
  ),
  JSON.stringify({ ...report, cases: results }, null, 1),
);
const { encode } = await import('@toon-format/toon');
console.log(encode(report));
process.exit(failed.length ? 1 : 0);
