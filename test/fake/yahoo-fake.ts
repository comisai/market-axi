// A fake Yahoo Finance for the tests: the same paths, the same cookie and
// crumb rules, fixtures trimmed from real answers, and switches for the
// failures Yahoo has shown: a stale crumb, a refused crumb, a 429, a Gate
// refusal and the consent redirect.

import { readFileSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'),
  );

const QUOTE = fixture('quote') as Record<string, unknown>;
const CHART = fixture('chart') as Record<string, unknown>;
const SUMMARY = fixture('summary') as Record<string, Record<string, unknown>>;
const TIMESERIES = fixture('timeseries');
const OPTIONS = fixture('options') as { first: unknown; second: unknown };
const SEARCH = fixture('search') as Record<string, unknown>;
const SCREENER = fixture('screener');
const TRENDING = fixture('trending');
const MARKET = fixture('market');

export const COOKIE = 'A3=test-cookie-a3';
export const CRUMB = 'testCrumb01';

export interface FakeOptions {
  /** The first request with a valid crumb is refused as stale, once. */
  stale?: boolean;
  /** The crumb endpoint answers this status. */
  crumbStatus?: number;
  /** Paths matching this answer 429. */
  limit?: RegExp;
  /** Every answer carries this comis-refusal header, as the Gate would. */
  refusal?: string;
  /** The cookie request is sent to the consent page. */
  consent?: boolean;
}

export interface Seen {
  method: string;
  path: string;
  ua: string;
  accept: string;
  cookie: string;
  crumb: string | null;
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type':
      typeof body === 'string'
        ? 'text/plain;charset=utf-8'
        : 'application/json;charset=utf-8',
    ...headers,
  });
  res.end(text);
}

const notFound = (key: string, description: string) => ({
  [key]: { result: null, error: { code: 'Not Found', description } },
});

const unauthorized = (key: string, description: string) => ({
  [key]: { result: null, error: { code: 'Unauthorized', description } },
});

export async function startFake(options: FakeOptions = {}) {
  const seen: Seen[] = [];
  let staleLeft = options.stale === true;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://fake');
    const cookie = String(req.headers.cookie ?? '');
    const crumb = url.searchParams.get('crumb');
    seen.push({
      method: req.method ?? 'GET',
      path: url.pathname,
      ua: String(req.headers['user-agent'] ?? ''),
      accept: String(req.headers.accept ?? ''),
      cookie,
      crumb,
    });
    if (options.refusal) {
      send(res, 403, 'refused', { 'comis-refusal': options.refusal });
      return;
    }
    if (options.limit?.test(url.pathname)) {
      send(res, 429, 'Edge: Too Many Requests', { server: 'ATS' });
      return;
    }
    const p = url.pathname;
    if (p === '/') {
      if (options.consent) {
        send(res, 302, '', { location: 'https://guce.example.com/consent' });
        return;
      }
      send(res, 404, 'not found', {
        'set-cookie': `${COOKIE}; Expires=Thu, 16 Dec 2027 00:00:00 GMT; Domain=.example.com; Path=/; Secure; HttpOnly`,
      });
      return;
    }
    if (p === '/v1/test/getcrumb') {
      if (options.crumbStatus && options.crumbStatus !== 200) {
        send(res, options.crumbStatus, 'Too Many Requests');
        return;
      }
      if (!cookie.includes(COOKIE)) {
        send(res, 401, unauthorized('finance', 'Invalid Cookie'));
        return;
      }
      if (/application\/json/.test(String(req.headers.accept ?? ''))) {
        send(res, 406, { finance: { error: { code: 'Not Acceptable' } } });
        return;
      }
      send(res, 200, CRUMB);
      return;
    }
    const sessionPaths =
      /^\/(v7\/finance\/(quote|options)|v10\/finance\/quoteSummary)/;
    if (sessionPaths.test(p)) {
      const valid = cookie.includes(COOKIE) && crumb === CRUMB;
      if (!valid || staleLeft) {
        if (valid) staleLeft = false;
        send(res, 401, unauthorized('finance', 'Invalid Crumb'));
        return;
      }
    }
    if (p === '/v7/finance/quote') {
      const symbols = (url.searchParams.get('symbols') ?? '').split(',');
      send(res, 200, {
        quoteResponse: {
          result: symbols.map((s) => QUOTE[s]).filter(Boolean),
          error: null,
        },
      });
      return;
    }
    let m = /^\/v8\/finance\/chart\/(.+)$/.exec(p);
    if (m) {
      const symbol = decodeURIComponent(m[1] as string);
      const interval = url.searchParams.get('interval');
      if (interval === '1m' && url.searchParams.get('range') === '1y') {
        send(res, 422, {
          chart: {
            result: null,
            error: {
              code: 'Unprocessable Entity',
              description:
                'Only 8 days worth of 1m granularity data are allowed to be fetched per request.',
            },
          },
        });
        return;
      }
      const key =
        interval && /m$|h$/.test(interval) && interval !== '1mo'
          ? `${symbol}@15m`
          : interval === '1mo' && CHART[`${symbol}@1mo`]
            ? `${symbol}@1mo`
            : symbol;
      const data = CHART[key];
      if (!data) {
        send(
          res,
          404,
          notFound('chart', 'No data found, symbol may be delisted'),
        );
        return;
      }
      send(res, 200, data);
      return;
    }
    m = /^\/v10\/finance\/quoteSummary\/(.+)$/.exec(p);
    if (m) {
      const symbol = decodeURIComponent(m[1] as string);
      const all = SUMMARY[symbol];
      if (!all) {
        send(
          res,
          404,
          notFound('quoteSummary', `Quote not found for symbol: ${symbol}`),
        );
        return;
      }
      const modules = (url.searchParams.get('modules') ?? '').split(',');
      const result = Object.fromEntries(
        modules.filter((k) => k in all).map((k) => [k, all[k]]),
      );
      send(res, 200, { quoteSummary: { result: [result], error: null } });
      return;
    }
    m = /^\/ws\/fundamentals-timeseries\/v1\/finance\/timeseries\/(.+)$/.exec(
      p,
    );
    if (m) {
      const symbol = decodeURIComponent(m[1] as string);
      const types = (url.searchParams.get('type') ?? '').split(',');
      if (symbol === 'AAPL' && types[0]?.startsWith('annual')) {
        send(res, 200, TIMESERIES);
        return;
      }
      send(res, 200, {
        timeseries: {
          result: types.map((t) => ({ meta: { symbol: [symbol], type: [t] } })),
          error: null,
        },
      });
      return;
    }
    m = /^\/v7\/finance\/options\/(.+)$/.exec(p);
    if (m) {
      const symbol = decodeURIComponent(m[1] as string);
      if (symbol !== 'AAPL') {
        send(res, 200, {
          optionChain: {
            result: [
              {
                underlyingSymbol: symbol,
                expirationDates: [],
                strikes: [],
                options: [],
              },
            ],
            error: null,
          },
        });
        return;
      }
      send(
        res,
        200,
        url.searchParams.get('date') ? OPTIONS.second : OPTIONS.first,
      );
      return;
    }
    if (p === '/v1/finance/search') {
      const q = url.searchParams.get('q') ?? '';
      send(res, 200, SEARCH[q] ?? { quotes: [], news: [] });
      return;
    }
    if (p === '/v1/finance/screener/predefined/saved') {
      send(res, 200, SCREENER);
      return;
    }
    if (/^\/v1\/finance\/trending\//.test(p)) {
      send(res, 200, TRENDING);
      return;
    }
    if (p === '/v6/finance/quote/marketSummary') {
      send(res, 200, MARKET);
      return;
    }
    send(res, 404, notFound('finance', 'No such path'));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
