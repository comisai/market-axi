// Prices now: quote, markets, trending, and the home view.

import type { CommandInput } from '../cli/table.ts';
import { AxiError, usage } from '../errors.ts';
import type { Client } from '../http.ts';
import {
  list,
  localTime,
  major,
  money,
  move,
  num,
  obj,
  pct,
  perShare,
  round,
  str,
} from '../values.ts';
import {
  binPath,
  choiceFlag,
  client,
  columnsFlag,
  countLine,
  intFlag,
  listOutput,
  type Row,
  SOURCE,
  symbolArg,
} from './common.ts';

export const QUOTE_COLUMNS = [
  'symbol',
  'name',
  'price',
  'change',
  'change_pct',
  'currency',
  'time',
  'state',
  'delay_min',
  'exchange',
  'type',
  'prev_close',
  'open',
  'day_low',
  'day_high',
  'volume',
  'avg_volume',
  'market_cap',
  'pe',
  'forward_pe',
  'eps',
  'eps_currency',
  'dividend_yield_pct',
  'year_low',
  'year_high',
  'year_change_pct',
  'post_price',
  'post_change_pct',
  'pre_price',
  'pre_change_pct',
  'quoted_currency',
] as const;

const QUOTE_DEFAULT = ['symbol', 'price', 'change_pct', 'currency', 'time'];

/** One v7 quote as a row. Prices are in the major currency unit. */
export function quoteRow(q: Record<string, unknown>): Row {
  const m = money(q.currency, q.priceHint);
  const tz = q.exchangeTimezoneName;
  const financial = str(q.financialCurrency);
  // Yahoo divides the price by earnings even when they are in different
  // currencies (a Tel Aviv price in shekels, earnings in dollars). Such a
  // ratio is wrong, so it is left out.
  const sameCurrency = !financial || financial === m.currency;
  return {
    symbol: str(q.symbol),
    name: str(q.shortName) ?? str(q.longName) ?? str(q.displayName),
    price: major(q.regularMarketPrice, m),
    change: move(q.regularMarketChange, m, q.regularMarketPrice),
    change_pct: pct(q.regularMarketChangePercent),
    currency: m.currency,
    time: localTime(q.regularMarketTime, tz),
    state: str(q.marketState),
    delay_min: num(q.exchangeDataDelayedBy),
    exchange: str(q.fullExchangeName) ?? str(q.exchange),
    type: str(q.quoteType),
    prev_close: major(q.regularMarketPreviousClose, m),
    open: major(q.regularMarketOpen, m),
    day_low: major(q.regularMarketDayLow, m),
    day_high: major(q.regularMarketDayHigh, m),
    volume: num(q.regularMarketVolume),
    avg_volume: num(q.averageDailyVolume3Month),
    // Yahoo already gives market capitalization in the major unit.
    market_cap: num(q.marketCap),
    pe: sameCurrency ? round(num(q.trailingPE)) : null,
    forward_pe: sameCurrency ? round(num(q.forwardPE)) : null,
    eps: perShare(q.epsTrailingTwelveMonths),
    eps_currency: financial ?? null,
    dividend_yield_pct: pct(q.dividendYield),
    year_low: major(q.fiftyTwoWeekLow, m),
    year_high: major(q.fiftyTwoWeekHigh, m),
    year_change_pct: pct(q.fiftyTwoWeekChangePercent),
    post_price: major(q.postMarketPrice, m),
    post_change_pct: pct(q.postMarketChangePercent),
    pre_price: major(q.preMarketPrice, m),
    pre_change_pct: pct(q.preMarketChangePercent),
    quoted_currency: m.quoted ?? null,
  };
}

/** The v7 quote of up to 99 symbols in one request. */
export async function quotes(
  c: Client,
  symbols: readonly string[],
): Promise<Record<string, unknown>[]> {
  const json = await c.get({
    host: 'query2',
    path: '/v7/finance/quote',
    query: { symbols: symbols.join(',') },
    session: true,
    what: symbols.length === 1 ? `${symbols[0]}` : 'these symbols',
  });
  const response = obj(obj(json).quoteResponse);
  if (!Array.isArray(response.result))
    throw new AxiError(
      'shape_changed',
      "Yahoo's quote answer has no result list. Its interface may have changed; run `market-axi check`.",
    );
  return list(response.result).map(obj);
}

/** Notes on units and delays, so a reader never mistakes them. */
export function quoteNotes(rows: readonly Row[]): Row {
  const notes: Row = {};
  const converted = rows
    .filter((r) => r.quoted_currency)
    .map((r) => `${r.symbol} ${r.quoted_currency} as ${r.currency}`);
  if (converted.length)
    notes.units = `Yahoo quotes some prices in a minor unit (pence, cents, agorot); shown here in the major unit: ${converted.join(', ')}.`;
  const delays = new Map<number, string[]>();
  for (const r of rows) {
    const d = r.delay_min;
    if (typeof d === 'number' && d > 0)
      delays.set(d, [...(delays.get(d) ?? []), String(r.symbol)]);
  }
  if (delays.size)
    notes.delayed = [...delays]
      .map(([d, s]) => `${s.join(', ')}: ${d} min`)
      .join('; ');
  return notes;
}

export async function quote(input: CommandInput): Promise<string> {
  const symbols = [...new Set(input.positionals.map(symbolArg))];
  if (!symbols.length) throw usage('Name at least one symbol.');
  if (symbols.length > 99) throw usage('Ask for at most 99 symbols at a time.');
  const columns = columnsFlag(input.values.fields, QUOTE_DEFAULT, [
    ...QUOTE_COLUMNS,
  ]);
  const results = await quotes(client(input), symbols);
  const rows = results.map(quoteRow);
  const found = new Set(rows.map((r) => String(r.symbol)));
  const missing = symbols.filter((s) => !found.has(s));
  if (!rows.length)
    throw new AxiError(
      'not_found',
      `Yahoo has no quote for ${symbols.join(', ')}. Find the symbol with \`market-axi search <name>\`; Tel Aviv listings end in .TA, London in .L, and US share classes use a dash, as BRK-B.`,
    );
  const crossCurrency = rows
    .filter((r) => r.eps_currency && r.eps_currency !== r.currency)
    .map((r) => String(r.symbol));
  return listOutput({
    key: 'quotes',
    summary: countLine(rows.length, symbols.length, 'quote'),
    head: {
      ...(missing.length ? { not_found: missing.join(', ') } : {}),
      times: "each exchange's local time",
      ...quoteNotes(rows),
      ...(crossCurrency.length &&
      (columns.includes('pe') || columns.includes('forward_pe'))
        ? {
            pe_left_out: `${crossCurrency.join(', ')}: price and earnings are in different currencies`,
          }
        : {}),
      source: SOURCE,
    },
    rows,
    columns,
    help: [
      `Run \`market-axi history ${rows[0]?.symbol} --range 1y\` for its price history`,
      `Run \`market-axi stats ${rows[0]?.symbol}\` for valuation and key figures`,
      'Run `market-axi quote <symbols> --fields symbol,name,price,change_pct,market_cap` for other columns',
    ],
    full: input.values.full === true,
    narrower: 'fewer symbols or --fields',
  });
}

/** Regions Yahoo's market summary knows. */
export const REGIONS = [
  'US',
  'GB',
  'AU',
  'CA',
  'DE',
  'FR',
  'IT',
  'ES',
  'HK',
  'IN',
  'SG',
  'TW',
  'BR',
  'NZ',
] as const;

const MARKET_COLUMNS = [
  'symbol',
  'name',
  'price',
  'change_pct',
  'time',
  'change',
  'currency',
  'state',
  'exchange',
] as const;

async function marketRows(c: Client, region: string): Promise<Row[]> {
  const json = await c.get({
    host: 'query2',
    path: '/v6/finance/quote/marketSummary',
    query: { lang: 'en-US', region },
    what: `the ${region} market summary`,
  });
  const result = obj(obj(json).marketSummaryResponse).result;
  if (!Array.isArray(result))
    throw new AxiError(
      'shape_changed',
      "Yahoo's market summary has no result list. Its interface may have changed; run `market-axi check`.",
    );
  return result.map((item) => {
    const q = obj(item);
    const m = money(q.currency, q.priceHint);
    return {
      symbol: str(q.symbol),
      name: str(q.shortName) ?? str(q.longName),
      price: major(q.regularMarketPrice, m),
      change_pct: pct(q.regularMarketChangePercent),
      time: localTime(q.regularMarketTime, q.exchangeTimezoneName),
      change: move(q.regularMarketChange, m, q.regularMarketPrice),
      currency: m.currency,
      state: str(q.marketState),
      exchange: str(q.fullExchangeName) ?? str(q.exchange),
    };
  });
}

export async function markets(input: CommandInput): Promise<string> {
  const region = choiceFlag(input.values.region, 'region', REGIONS, 'US');
  const rows = await marketRows(client(input), region);
  return listOutput({
    key: 'markets',
    summary: `${rows.length} market figures for ${region}`,
    head: { times: "each exchange's local time", source: SOURCE },
    rows,
    columns: columnsFlag(
      input.values.fields,
      ['symbol', 'name', 'price', 'change_pct', 'time'],
      [...MARKET_COLUMNS],
    ),
    help: [
      'Run `market-axi quote <symbols>` for any symbol, such as TEVA.TA or ^TA125.TA',
      'Run `market-axi trending` for the symbols most looked up now',
    ],
    full: input.values.full === true,
    narrower: '--fields',
  });
}

export async function trending(input: CommandInput): Promise<string> {
  const region = choiceFlag(input.values.region, 'region', REGIONS, 'US');
  const limit = intFlag(input.values.limit, 'limit', 10, 1, 25);
  const c = client(input);
  const json = await c.get({
    host: 'query2',
    path: `/v1/finance/trending/${region}`,
    query: { count: limit },
    what: `trending symbols in ${region}`,
  });
  const first = obj(list(obj(obj(json).finance).result)[0]);
  const symbols = list(first.quotes)
    .map((q) => str(obj(q).symbol))
    .filter((s): s is string => Boolean(s))
    .slice(0, limit);
  if (!symbols.length)
    return listOutput({
      key: 'trending',
      summary: `0 trending symbols for ${region}`,
      rows: [],
      columns: ['symbol', 'name', 'price', 'change_pct'],
      help: ['Run `market-axi markets` for the main indices'],
      full: false,
      narrower: '--limit',
    });
  const priced = new Map(
    (await quotes(c, symbols)).map((q) => [str(q.symbol), quoteRow(q)]),
  );
  const rows = symbols.map((s) => priced.get(s) ?? { symbol: s });
  return listOutput({
    key: 'trending',
    summary: `${plainCount(rows.length)} trending in ${region}, most looked up first`,
    head: { ...quoteNotes(rows), source: SOURCE },
    rows,
    columns: ['symbol', 'name', 'price', 'change_pct', 'currency'],
    help: [
      `Run \`market-axi news ${symbols[0]}\` for why it is moving`,
      `Run \`market-axi quote ${symbols.slice(0, 3).join(' ')} --fields symbol,name,price,change_pct,volume\` for volume`,
    ],
    full: input.values.full === true,
    narrower: '--limit',
  });
}

const plainCount = (n: number) => `${n} ${n === 1 ? 'symbol' : 'symbols'}`;

export const DESCRIPTION =
  'Read market data from Yahoo Finance (unofficial): quotes, history, fundamentals, analysts, options, news and screens';

export async function home(input: CommandInput): Promise<string> {
  const rows = await marketRows(client(input), 'US');
  return listOutput({
    key: 'markets',
    summary: `${rows.length} US market figures`,
    head: {
      bin: binPath(process.argv[1]),
      description: DESCRIPTION,
      times: "each exchange's local time",
      source: SOURCE,
    },
    rows,
    columns: ['symbol', 'name', 'price', 'change_pct', 'time'],
    help: [
      'Run `market-axi quote <symbols>` for prices, such as `market-axi quote AAPL TEVA.TA ILS=X`',
      'Run `market-axi search <name>` to find a symbol',
      'Run `market-axi help` for every command',
    ],
    full: false,
    narrower: 'market-axi markets --fields symbol,price',
  });
}
