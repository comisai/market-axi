// A live self-test: each step Yahoo has broken for clients before, tried once
// in order, with what to do when one fails. It exits 1 when any step fails.

import type { CommandInput } from '../cli/table.ts';
import { AxiError } from '../errors.ts';
import { Client, USER_AGENT } from '../http.ts';
import { render } from '../output/toon.ts';
import { list, num, obj } from '../values.ts';
import type { Row } from './common.ts';

interface Step {
  step: string;
  needs: string;
  run: (c: Client) => Promise<string>;
}

const STEPS: readonly Step[] = [
  {
    step: 'chart',
    needs: 'nothing',
    run: async (c) => {
      const j = obj(
        await c.get({
          host: 'query2',
          path: '/v8/finance/chart/AAPL',
          query: { range: '5d', interval: '1d' },
          what: 'the AAPL chart',
        }),
      );
      const bars = list(obj(list(obj(j.chart).result)[0]).timestamp).length;
      if (!bars) throw new AxiError('shape_changed', 'no bars');
      return `${bars} bars`;
    },
  },
  {
    step: 'search',
    needs: 'nothing',
    run: async (c) => {
      const j = obj(
        await c.get({
          host: 'query2',
          path: '/v1/finance/search',
          query: { q: 'apple', quotesCount: 3, newsCount: 1 },
          what: 'a search',
        }),
      );
      return `${list(j.quotes).length} matches, ${list(j.news).length} headlines`;
    },
  },
  {
    step: 'quote',
    needs: 'session',
    run: async (c) => {
      const j = obj(
        await c.get({
          host: 'query2',
          path: '/v7/finance/quote',
          query: { symbols: 'AAPL,TEVA.TA' },
          session: true,
          what: 'a quote',
        }),
      );
      const n = list(obj(j.quoteResponse).result).length;
      if (!n) throw new AxiError('shape_changed', 'no quotes');
      return `${n} quotes`;
    },
  },
  {
    step: 'summary',
    needs: 'session',
    run: async (c) => {
      const j = obj(
        await c.get({
          host: 'query2',
          path: '/v10/finance/quoteSummary/AAPL',
          query: { modules: 'price,financialData', formatted: 'false' },
          session: true,
          what: 'a summary',
        }),
      );
      const r = obj(list(obj(j.quoteSummary).result)[0]);
      if (num(obj(r.price).regularMarketPrice) === null)
        throw new AxiError('shape_changed', 'no price');
      return `${Object.keys(r).length} modules`;
    },
  },
  {
    step: 'fundamentals',
    needs: 'nothing',
    run: async (c) => {
      const now = Math.floor(Date.now() / 1000);
      const j = obj(
        await c.get({
          host: 'query1',
          path: '/ws/fundamentals-timeseries/v1/finance/timeseries/AAPL',
          query: {
            type: 'annualNetIncome',
            period1: now - 3 * 366 * 86_400,
            period2: now,
          },
          what: 'a fundamentals series',
        }),
      );
      const r = obj(list(obj(j.timeseries).result)[0]);
      return `${list(r.annualNetIncome).length} points`;
    },
  },
];

const ADVICE: Record<string, string> = {
  rate_limited:
    'Yahoo is limiting requests: wait the time it named, then check again.',
  session_refused:
    'Yahoo refused the session step. If chart and search pass, Yahoo changed what it accepts from clients like this one: tell the owner, and update market-axi or the Gate catalog entry.',
  consent_required:
    'Yahoo asks for consent in this region; session commands cannot run here.',
  refused: 'The Gate refused the request: tell the owner.',
  unreachable: 'Yahoo or the proxy could not be reached: check the network.',
  shape_changed:
    'Yahoo answered in an unexpected form: its interface may have changed; report it.',
};

export async function check(input: CommandInput): Promise<string> {
  const c = new Client(input.io.env, input.io.http, input.io.now);
  const rows: Row[] = [];
  const failed: string[] = [];
  for (const s of STEPS) {
    const started = performance.now();
    try {
      const note = await s.run(c);
      rows.push({
        step: s.step,
        needs: s.needs,
        result: 'pass',
        ms: Math.round(performance.now() - started),
        note,
      });
    } catch (error) {
      const code = error instanceof AxiError ? error.code : 'internal_error';
      failed.push(s.step);
      rows.push({
        step: s.step,
        needs: s.needs,
        result: code,
        ms: Math.round(performance.now() - started),
        note: ADVICE[code] ?? (error instanceof Error ? error.message : ''),
      });
      // A refusal from Yahoo is not tried against again in the same check.
      if (code === 'rate_limited' || code === 'refused') break;
    }
  }
  const doc = {
    summary: failed.length
      ? `${failed.length} of ${STEPS.length} steps failed: ${failed.join(', ')}`
      : `${rows.length} of ${STEPS.length} steps passed`,
    user_agent: USER_AGENT,
    requests: c.sent,
    steps: rows,
  };
  if (failed.length)
    throw new AxiError(
      'check_failed',
      `market-axi could not complete ${failed.join(', ')}.`,
      {},
      doc,
    );
  return render(doc, ['Run `market-axi` for the market summary']);
}
