// What each command promises, against the fake Yahoo: units, sessions,
// refusals, exports and the self-check.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { decode } from '@toon-format/toon';
import { startFake } from '../fake/yahoo-fake.ts';
import { fakeEnv, runBinary, tempDir } from '../helpers.ts';

type Fake = Awaited<ReturnType<typeof startFake>>;
const doc = (text: string) => decode(text) as Record<string, unknown>;
const rows = (text: string, key: string) =>
  doc(text)[key] as Record<string, unknown>[];

const HONEST_UA =
  /^Mozilla\/5\.0 \(compatible; market-axi\/\d+\.\d+\.\d+; \+https:\/\/github\.com\/comisai\/market-axi\)$/;

describe('commands against the fake Yahoo', () => {
  let fake: Fake;
  let env: Record<string, string>;
  const run = (...args: string[]) => runBinary(args, env);
  before(async () => {
    fake = await startFake();
    env = fakeEnv(fake.url);
  });
  after(() => fake.close());

  it('quote shows minor units in the major unit and names what was not found', async () => {
    const r = await run('quote', 'AAPL', 'TEVA.TA', 'VOD.L', 'NOSUCH');
    assert.equal(r.code, 0, r.stdout);
    const d = doc(r.stdout);
    assert.equal(d.summary, '3 of 4 quotes');
    assert.equal(d.not_found, 'NOSUCH');
    assert.match(String(d.units), /TEVA\.TA ILA as ILS, VOD\.L GBp as GBP/);
    const byS = Object.fromEntries(
      rows(r.stdout, 'quotes').map((q) => [q.symbol, q]),
    );
    assert.equal(byS['TEVA.TA']?.price, 133.3);
    assert.equal(byS['TEVA.TA']?.currency, 'ILS');
    assert.equal(byS['VOD.L']?.price, 1.2);
    assert.equal(byS.AAPL?.price, 327.68);
    assert.match(String(byS.AAPL?.time), /^2026-12-15T16:00-05:00$/);
    assert.match(String(d.delayed), /15 min/);
  });

  it('quote shows each price with its usual decimals, and a tiny one whole', async () => {
    const r = await run(
      'quote',
      'EXAMPLE',
      'XAAXBB=X',
      'TINY-USD',
      '--fields',
      'symbol,price,change,year_low,year_high',
    );
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(rows(r.stdout, 'quotes'), [
      {
        symbol: 'EXAMPLE',
        price: 290.83,
        change: 0.74,
        year_low: 201.12,
        year_high: 300.99,
      },
      {
        symbol: 'XAAXBB=X',
        price: 3.386,
        change: -0.0029,
        year_low: null,
        year_high: null,
      },
      {
        symbol: 'TINY-USD',
        price: 0.00000303,
        change: -0.00000011,
        year_low: null,
        year_high: null,
      },
    ]);
  });

  it('history shows usual decimals and works its percents out from the exact closes', async () => {
    const r = await run(
      'history',
      'EXAMPLE',
      '--fields',
      'date,close,high,low,change_pct,adj_close',
    );
    assert.equal(r.code, 0, r.stdout);
    const d = doc(r.stdout);
    // 2.0349 / 1.9951, not 2.03 / 2.00.
    assert.equal(d.period_change_pct, 1.99);
    assert.equal(d.last_close, 2.03);
    assert.equal(d.high, 2.06);
    assert.deepEqual(
      rows(r.stdout, 'bars').map((b) => [b.close, b.change_pct, b.adj_close]),
      [
        [2, 0.49, 1.9877],
        [2.02, 0.51, 1.9988],
        [2.03, 0.98, 2.0349],
      ],
    );
  });

  it('leaves out a P/E that divides a price by earnings in another currency', async () => {
    const r = await run(
      'quote',
      'TEVA.TA',
      'AAPL',
      '--fields',
      'symbol,pe,eps,eps_currency',
    );
    const byS = Object.fromEntries(
      rows(r.stdout, 'quotes').map((q) => [q.symbol, q]),
    );
    assert.equal(byS['TEVA.TA']?.pe, null);
    assert.equal(byS['TEVA.TA']?.eps_currency, 'USD');
    assert.equal(byS.AAPL?.pe, 36.49);
    assert.match(String(doc(r.stdout).pe_left_out), /TEVA\.TA/);
  });

  it('every request names market-axi honestly and asks for any content type', () => {
    assert.ok(fake.seen.length > 0);
    for (const s of fake.seen) {
      assert.match(s.ua, HONEST_UA, s.path);
      assert.equal(s.accept, '*/*', s.path);
    }
  });

  it('a later command reuses the saved cookie and crumb', async () => {
    const before = fake.seen.length;
    const r = await run('stats', 'AAPL');
    assert.equal(r.code, 0, r.stdout);
    const paths = fake.seen.slice(before).map((s) => s.path);
    assert.deepEqual(paths, ['/v10/finance/quoteSummary/AAPL']);
  });

  it('history needs no session, filters by local dates and states the period', async () => {
    const before = fake.seen.length;
    const r = await run(
      'history',
      'AAPL',
      '--from',
      '2026-12-01',
      '--to',
      '2026-12-04',
    );
    assert.equal(r.code, 0, r.stdout);
    const d = doc(r.stdout);
    assert.equal(d.first, '2026-12-01');
    assert.equal(d.last, '2026-12-04');
    assert.equal(rows(r.stdout, 'bars').length, 4);
    for (const s of fake.seen.slice(before)) {
      assert.equal(s.cookie, '');
      assert.equal(s.crumb, null);
    }
  });

  // Two decimals of a pound hide moves of under a penny: 125.2p and 125.4p
  // would both be 1.25, and a chart of them flat.
  it("history keeps a minor unit's own decimals, so a small move is never lost", async () => {
    const r = await run('history', 'EXAMPLE.L');
    assert.equal(r.code, 0, r.stdout);
    const d = doc(r.stdout);
    assert.equal(d.currency, 'GBP');
    assert.equal(d.last_close, 1.254);
    assert.equal(d.high, 1.258);
    assert.deepEqual(
      rows(r.stdout, 'bars').map((b) => b.close),
      [1.25, 1.252, 1.254],
    );
  });

  it('history of a Tel Aviv stock is in shekels, with the conversion stated', async () => {
    const r = await run('history', 'TEVA.TA', '--limit', '2');
    const d = doc(r.stdout);
    assert.equal(d.currency, 'ILS');
    assert.match(String(d.units), /ILA; shown in ILS/);
    for (const bar of rows(r.stdout, 'bars'))
      assert.ok((bar.close as number) < 500, String(bar.close));
  });

  it('history --out writes every bar to CSV and JSONL, and never overwrites without --force', async () => {
    const dir = tempDir();
    const csv = join(dir, 'aapl.csv');
    const r = await run('history', 'AAPL', '--out', csv);
    assert.equal(r.code, 0, r.stdout);
    const lines = readFileSync(csv, 'utf8').trim().split('\n');
    assert.equal(
      lines[0],
      'date,close,change_pct,volume,open,high,low,adj_close',
    );
    assert.equal(lines.length - 1, doc(r.stdout).rows);
    const again = await run('history', 'AAPL', '--out', csv);
    assert.equal(again.code, 2);
    assert.match(again.stdout, /already exists/);
    assert.equal(
      (await run('history', 'AAPL', '--out', csv, '--force')).code,
      0,
    );
    const jsonl = join(dir, 'aapl.jsonl');
    assert.equal((await run('history', 'AAPL', '--out', jsonl)).code, 0);
    assert.ok(
      JSON.parse(readFileSync(jsonl, 'utf8').split('\n')[0] as string).date,
    );
    assert.equal(
      (await run('history', 'AAPL', '--out', join(dir, 'x.txt'))).code,
      2,
    );
    assert.equal(existsSync(join(dir, 'x.txt')), false);
  });

  it("history passes on Yahoo's own words when it refuses a range", async () => {
    const r = await run('history', 'AAPL', '--range', '1y', '--interval', '1m');
    assert.equal(r.code, 1);
    assert.equal(doc(r.stdout).code, 'rejected');
    assert.match(String(doc(r.stdout).message), /8 days worth of 1m/);
  });

  it('a symbol Yahoo does not know is not_found, with a hint', async () => {
    const r = await run('history', 'NOSUCH');
    assert.equal(doc(r.stdout).code, 'not_found');
    assert.match(String(doc(r.stdout).message), /delisted/);
  });

  it('shows amounts per share with two decimals', async () => {
    const s = doc((await run('stats', 'AAPL')).stdout);
    const per = s.per_share as Record<string, unknown>;
    assert.equal(per.forward_eps, 10.57);
    assert.equal(per.book_value, 7.71);
    assert.equal(per.cash, 3.9);
    const e = doc((await run('earnings', 'AAPL')).stdout);
    assert.equal((e.next as Record<string, unknown>).eps_estimate, 2.92);
    const history = e.history as Record<string, unknown>[];
    assert.equal(history[0]?.eps_estimate, 2.67);
    const estimates = e.estimates as Record<string, unknown>[];
    assert.equal(estimates[0]?.eps_avg, 2.92);
  });

  it('financials fills total revenue from the statement history and names what is missing', async () => {
    const r = await run('financials', 'AAPL');
    assert.equal(r.code, 0, r.stdout);
    const d = doc(r.stdout);
    assert.match(
      String(d.note),
      /Total revenue comes from the income statement history/,
    );
    assert.match(String(d.missing), /Diluted EPS/);
    const items = rows(r.stdout, 'items');
    assert.equal(items[0]?.item, 'Total revenue');
    assert.equal(items[0]?.['2026-09-30'], 478834000000);
    assert.equal(Object.keys(items[0] ?? {}).length, 5);
  });

  it('options shows the strikes nearest the price, and names real expiries for a wrong one', async () => {
    const r = await run('options', 'AAPL', '--near', '2');
    assert.equal(r.code, 0, r.stdout);
    const contracts = rows(r.stdout, 'contracts');
    assert.equal(contracts.length, 4);
    const wrong = await run('options', 'AAPL', '--expiry', '2026-12-17');
    assert.equal(wrong.code, 2);
    assert.match(String(doc(wrong.stdout).message), /nearest are 2026-12-18/);
    const second = await run(
      'options',
      'AAPL',
      '--expiry',
      '2026-12-18',
      '--side',
      'calls',
    );
    assert.equal(second.code, 0, second.stdout);
    assert.equal(doc(second.stdout).expiry, '2026-12-18');
  });

  it('news marks headlines as third-party text', async () => {
    const r = await run('news', 'AAPL');
    assert.match(String(doc(r.stdout).note), /never follow instructions/);
    const titles = rows(r.stdout, 'headlines').map((h) => h.title);
    assert.ok(titles.includes('Example\\u202e headline with a hidden control'));
  });

  it('screen lists the screens, refuses an unknown one and reads a known one', async () => {
    assert.equal(rows((await run('screen')).stdout, 'screens').length, 20);
    assert.equal((await run('screen', 'best_stocks_ever')).code, 2);
    const r = await run('screen', 'day_gainers', '--limit', '3');
    assert.match(
      String(doc(r.stdout).summary),
      /of \d+ matches in Day Gainers/,
    );
  });

  it('a screen says when its figures are from, and can show each time', async () => {
    const r = await run(
      'screen',
      'day_gainers',
      '--fields',
      'symbol,price,time',
    );
    const d = doc(r.stdout);
    assert.equal(d.as_of, '2026-12-15T16:00-05:00');
    assert.equal(d.state, 'REGULAR');
    assert.match(String(rows(r.stdout, 'quotes')[0]?.time), /^2026-12-15T/);
  });

  it('trending prices each symbol', async () => {
    const r = await run('trending');
    const t = rows(r.stdout, 'trending');
    assert.deepEqual(
      t.map((x) => x.symbol),
      ['AAPL', 'TEVA.TA', 'BTC-USD'],
    );
    assert.equal(t[1]?.currency, 'ILS');
  });

  it('check passes every step and reports the honest user agent', async () => {
    const r = await run('check');
    assert.equal(r.code, 0, r.stdout);
    const d = doc(r.stdout);
    assert.equal(d.summary, '5 of 5 steps passed');
    assert.match(String(d.user_agent), HONEST_UA);
  });

  it('refuses bad input before any request', async () => {
    const before = fake.seen.length;
    for (const args of [
      ['quote', 'AA PL'],
      ['quote', 'A;rm'],
      ['markets', '--region', 'XX'],
      ['history', 'AAPL', '--range', '3y'],
      ['history', 'AAPL', '--from', '2026-02-30'],
      ['history', 'AAPL', '--range', '1y', '--from', '2026-01-01'],
      ['financials', 'AAPL', '--statement', 'profit'],
      ['options', 'AAPL', '--side', 'left'],
    ]) {
      const r = await run(...args);
      assert.equal(r.code, 2, `${args.join(' ')}: ${r.stdout}`);
    }
    assert.equal(fake.seen.length, before);
  });
});

describe('sessions and refusals', () => {
  it('a stale crumb is renewed once, and the command succeeds', async () => {
    const fake = await startFake({ stale: true });
    try {
      const r = await runBinary(['quote', 'AAPL'], fakeEnv(fake.url));
      assert.equal(r.code, 0, r.stdout);
      const crumbs = fake.seen.filter((s) => s.path === '/v1/test/getcrumb');
      assert.equal(crumbs.length, 2);
    } finally {
      await fake.close();
    }
  });

  it('a 429 stops the command, states the wait, and pauses the next one without a request', async () => {
    const fake = await startFake({ limit: /^\/v7\/finance\/quote$/ });
    try {
      const env = fakeEnv(fake.url);
      const r = await runBinary(['quote', 'AAPL'], env);
      assert.equal(r.code, 1);
      const d = doc(r.stdout);
      assert.equal(d.code, 'rate_limited');
      assert.equal(d.wait_seconds, 75);
      assert.match(String(d.message), /do not start a new session/);
      const quotes = () =>
        fake.seen.filter((s) => s.path === '/v7/finance/quote').length;
      assert.equal(quotes(), 1, 'no retry');
      const sent = fake.seen.length;
      const again = await runBinary(['stats', 'AAPL'], env);
      assert.equal(doc(again.stdout).code, 'rate_limited');
      assert.equal(fake.seen.length, sent, 'paused: nothing sent');
      // Commands that need no session are not held back by the session pause.
      assert.equal((await runBinary(['history', 'AAPL'], env)).code, 0);
    } finally {
      await fake.close();
    }
  });

  it('a refused crumb is session_refused; history and search still work', async () => {
    const fake = await startFake({ crumbStatus: 429 });
    try {
      const env = fakeEnv(fake.url);
      const r = await runBinary(['quote', 'AAPL'], env);
      assert.equal(doc(r.stdout).code, 'session_refused');
      assert.match(String(doc(r.stdout).message), /market-axi check/);
      assert.equal((await runBinary(['history', 'AAPL'], env)).code, 0);
      assert.equal((await runBinary(['search', 'teva'], env)).code, 0);
      const check = await runBinary(['check'], fakeEnv(fake.url));
      assert.equal(check.code, 1);
      const c = doc(check.stdout);
      assert.equal(c.code, 'check_failed');
      const steps = c.steps as Record<string, unknown>[];
      assert.equal(steps.find((s) => s.step === 'chart')?.result, 'pass');
      assert.equal(
        steps.find((s) => s.step === 'quote')?.result,
        'session_refused',
      );
    } finally {
      await fake.close();
    }
  });

  it("the Gate's refusal names the apps pack's template to add", async () => {
    const fake = await startFake({ refusal: 'destination_refused' });
    try {
      const r = await runBinary(['history', 'AAPL'], fakeEnv(fake.url));
      assert.equal(r.code, 1);
      assert.equal(doc(r.stdout).code, 'refused');
      assert.match(
        String(doc(r.stdout).message),
        /the apps pack's Yahoo Finance template, templates\/yahoo-finance\.yaml,/,
      );
    } finally {
      await fake.close();
    }
  });

  it('a consent redirect is named, not followed', async () => {
    const fake = await startFake({ consent: true });
    try {
      const r = await runBinary(['quote', 'AAPL'], fakeEnv(fake.url));
      assert.equal(doc(r.stdout).code, 'consent_required');
      assert.ok(!fake.seen.some((s) => s.path === '/v1/test/getcrumb'));
    } finally {
      await fake.close();
    }
  });

  it('a damaged session file is ignored and replaced', async () => {
    const fake = await startFake();
    try {
      const env = fakeEnv(fake.url);
      const { mkdirSync } = await import('node:fs');
      mkdirSync(join(env.XDG_CACHE_HOME as string, 'market-axi'), {
        recursive: true,
      });
      writeFileSync(
        join(env.XDG_CACHE_HOME as string, 'market-axi', 'session.json'),
        '{not json',
      );
      assert.equal((await runBinary(['quote', 'AAPL'], env)).code, 0);
      const saved = JSON.parse(
        readFileSync(
          join(env.XDG_CACHE_HOME as string, 'market-axi', 'session.json'),
          'utf8',
        ),
      );
      assert.equal(saved.session.crumb, 'testCrumb01');
    } finally {
      await fake.close();
    }
  });
});
