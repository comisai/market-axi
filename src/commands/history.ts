// Prices over time from the chart endpoint, which needs no session: history,
// and dividends with splits.

import type { CommandInput } from '../cli/table.ts';
import { AxiError, usage } from '../errors.ts';
import type { Client } from '../http.ts';
import { exportFile, exportOptions } from '../output/export.ts';
import {
  barPrice,
  isoDate,
  list,
  localDate,
  localTime,
  type Money,
  major,
  money,
  num,
  obj,
  round,
  str,
} from '../values.ts';
import {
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

export const RANGES = [
  '1d',
  '5d',
  '1mo',
  '3mo',
  '6mo',
  'ytd',
  '1y',
  '2y',
  '5y',
  '10y',
  'max',
] as const;

export const INTERVALS = [
  '1m',
  '2m',
  '5m',
  '15m',
  '30m',
  '60m',
  '90m',
  '1h',
  '1d',
  '5d',
  '1wk',
  '1mo',
  '3mo',
] as const;

const INTRADAY = new Set(['1m', '2m', '5m', '15m', '30m', '60m', '90m', '1h']);

export const BAR_COLUMNS = [
  'date',
  'close',
  'change_pct',
  'volume',
  'open',
  'high',
  'low',
  'adj_close',
] as const;

export interface Chart {
  meta: Record<string, unknown>;
  money: Money;
  zone: unknown;
  bars: Row[];
  /** The whole period's change, from the close before it when Yahoo gives one. */
  change_pct: number | null;
  from_before: boolean;
  /** Bars Yahoo sent without a closing price, left out. */
  blank: number;
  dividends: Row[];
  splits: Row[];
}

export interface ChartAsk {
  symbol: string;
  interval: string;
  range?: string;
  /** Local exchange dates, both included. */
  from?: string;
  to?: string;
  events?: boolean;
}

const DAY = 86_400;

export async function chart(c: Client, ask: ChartAsk): Promise<Chart> {
  const query: Record<string, string | number> = {
    interval: ask.interval,
    includePrePost: 'false',
    ...(ask.events ? { events: 'div,split' } : {}),
  };
  if (ask.from || ask.to) {
    // Widen by a day each side, then keep only the asked local dates.
    const from = ask.from
      ? Date.parse(`${ask.from}T00:00:00Z`) / 1000 - DAY
      : 0;
    const to = ask.to
      ? Date.parse(`${ask.to}T00:00:00Z`) / 1000 + 2 * DAY
      : Math.floor(Date.now() / 1000);
    query.period1 = Math.max(0, from);
    query.period2 = to;
  } else query.range = ask.range ?? '1mo';
  const json = await c.get({
    host: 'query2',
    path: `/v8/finance/chart/${encodeURIComponent(ask.symbol)}`,
    query,
    what: ask.symbol,
  });
  const result = obj(list(obj(obj(json).chart).result)[0]);
  const meta = obj(result.meta);
  if (!Object.keys(meta).length)
    throw new AxiError(
      'shape_changed',
      "Yahoo's chart answer has no metadata. Its interface may have changed; run `market-axi check`.",
    );
  const m = money(meta.currency, meta.priceHint);
  const zone = meta.exchangeTimezoneName;
  const intraday = INTRADAY.has(ask.interval);
  const stamps = list(result.timestamp);
  const q = obj(list(obj(result.indicators).quote)[0]);
  const adj = obj(list(obj(result.indicators).adjclose)[0]).adjclose;
  const bars: Row[] = [];
  // Percents are worked out from the closes Yahoo sent, not the shown ones.
  const closes: number[] = [];
  let blank = 0;
  stamps.forEach((t, i) => {
    const at = (k: string) => list(q[k])[i];
    const exact = num(at('close'));
    if (exact === null) {
      blank++;
      return;
    }
    const date = intraday ? localTime(t, zone) : localDate(t, zone);
    if (!intraday && date && ask.from && date < ask.from) return;
    if (!intraday && date && ask.to && date > ask.to) return;
    closes.push(exact);
    bars.push({
      date,
      close: barPrice(exact, m),
      volume: num(at('volume')),
      open: barPrice(at('open'), m),
      high: barPrice(at('high'), m),
      low: barPrice(at('low'), m),
      adj_close: major(list(adj)[i], m, 4),
    });
  });
  const before = ask.range ? num(meta.chartPreviousClose) : null;
  let previous = before;
  bars.forEach((bar, i) => {
    const close = closes[i] as number;
    bar.change_pct =
      previous === null ? null : round((close / previous - 1) * 100);
    previous = close;
  });
  const start = before ?? closes[0];
  const end = closes.at(-1);
  const events = obj(result.events);
  const dividends = Object.values(obj(events.dividends)).map((d) => {
    const e = obj(d);
    return {
      date: localDate(e.date, zone),
      kind: 'dividend',
      amount: major(e.amount, m, 6),
      ratio: null,
    };
  });
  const splits = Object.values(obj(events.splits)).map((s) => {
    const e = obj(s);
    return {
      date: localDate(e.date, zone),
      kind: 'split',
      amount: null,
      ratio: str(e.splitRatio) ?? `${num(e.numerator)}:${num(e.denominator)}`,
    };
  });
  return {
    meta,
    money: m,
    zone,
    bars,
    change_pct:
      start !== undefined && end !== undefined
        ? round((end / start - 1) * 100)
        : null,
    from_before: before !== null,
    blank,
    dividends,
    splits,
  };
}

function extreme(
  bars: readonly Row[],
  key: 'high' | 'low',
  pick: (...values: number[]) => number,
): number | null {
  const values = bars
    .map((b) => b[key])
    .filter((v): v is number => typeof v === 'number');
  return values.length ? pick(...values) : null;
}

function dateFlag(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !isoDate(value))
    throw usage(`--${name} takes a date as YYYY-MM-DD.`);
  return value;
}

export async function history(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const v = input.values;
  const from = dateFlag(v.from, 'from');
  const to = dateFlag(v.to, 'to');
  if ((from || to) && v.range !== undefined)
    throw usage('Use --range or --from/--to, not both.');
  if (from && to && from > to) throw usage('--from is after --to.');
  const range = choiceFlag(v.range, 'range', RANGES, '1mo');
  const interval = choiceFlag(v.interval, 'interval', INTERVALS, '1d');
  const out = exportOptions(v);
  const limit = intFlag(v.limit, 'limit', 30, 1, 5000);
  const columns = columnsFlag(
    v.fields,
    ['date', 'close', 'change_pct', 'volume'],
    [...BAR_COLUMNS],
  );
  const ch = await chart(client(input), {
    symbol,
    interval,
    ...(from || to
      ? { ...(from ? { from } : {}), ...(to ? { to } : {}) }
      : { range }),
    events: v.events === true,
  });
  const { meta, bars } = ch;
  const first = bars[0];
  const last = bars.at(-1);
  const head: Row = {
    symbol,
    name: str(meta.longName) ?? str(meta.shortName),
    currency: ch.money.currency,
    ...(ch.money.quoted
      ? {
          units: `Yahoo quotes ${symbol} in ${ch.money.quoted}; shown in ${ch.money.currency}`,
        }
      : {}),
    exchange: str(meta.fullExchangeName) ?? str(meta.exchangeName),
    zone: str(meta.exchangeTimezoneName),
    interval,
    ...(from || to ? { from: from ?? 'start', to: to ?? 'now' } : { range }),
    ...(first && last
      ? {
          first: first.date,
          last: last.date,
          last_close: last.close,
          period_change_pct: ch.change_pct,
          period_base: ch.from_before
            ? 'the close before the first bar'
            : 'the first close',
          high: extreme(bars, 'high', Math.max),
          low: extreme(bars, 'low', Math.min),
        }
      : {}),
    ...(ch.blank ? { left_out: `${ch.blank} bars without a price` } : {}),
    adjusted: 'close is adjusted for splits; adj_close also for dividends',
    ...(v.events
      ? { dividends: ch.dividends.length, splits: ch.splits.length }
      : {}),
    source: SOURCE,
  };
  if (out)
    return exportFile(out, [...BAR_COLUMNS], bars, {
      symbol,
      currency: ch.money.currency,
      interval,
    });
  const shown = input.values.full === true ? bars : bars.slice(-limit);
  const events = [...ch.dividends, ...ch.splits].sort((a, b) =>
    String(a.date).localeCompare(String(b.date)),
  );
  const text = listOutput({
    key: 'bars',
    summary: bars.length
      ? `${countLine(shown.length, bars.length, 'bar')}${shown.length < bars.length ? ', the latest' : ''}`
      : `0 bars for ${symbol} in this window`,
    head:
      v.events && events.length ? { ...head, events: events.slice(-12) } : head,
    rows: shown,
    columns,
    keepLast: true,
    help: [
      `Run \`market-axi history ${symbol} --range 5y --interval 1wk\` for a longer view`,
      `Run \`market-axi history ${symbol} --range 1y --out ${symbol.replace(/[^A-Za-z0-9]/g, '_').toLowerCase()}.csv\` to save every bar for a workbook`,
    ],
    full: input.values.full === true,
    narrower: '--range, --interval or --out',
  });
  return text;
}

export async function dividends(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const range = choiceFlag(input.values.range, 'range', RANGES, '5y');
  const ch = await chart(client(input), {
    symbol,
    range,
    interval: '1mo',
    events: true,
  });
  const rows = [...ch.dividends, ...ch.splits].sort((a, b) =>
    String(a.date).localeCompare(String(b.date)),
  );
  const yearAgo = new Date(Date.now() - 365 * DAY * 1000)
    .toISOString()
    .slice(0, 10);
  const lastYear = ch.dividends
    .filter((d) => String(d.date) >= yearAgo)
    .reduce((sum, d) => sum + ((d.amount as number | null) ?? 0), 0);
  return listOutput({
    key: 'events',
    summary: `${countLine(rows.length, rows.length, 'event')} in ${range}: ${ch.dividends.length} dividends, ${ch.splits.length} splits`,
    head: {
      symbol,
      currency: ch.money.currency,
      ...(ch.money.quoted
        ? {
            units: `Yahoo quotes ${symbol} in ${ch.money.quoted}; amounts shown in ${ch.money.currency}`,
          }
        : {}),
      last_12_months: round(lastYear, 6),
      source: SOURCE,
    },
    rows,
    columns: ['date', 'kind', 'amount', 'ratio'],
    keepLast: true,
    help: [
      `Run \`market-axi dividends ${symbol} --range max\` for the whole record`,
      `Run \`market-axi stats ${symbol}\` for the current yield and payout ratio`,
    ],
    full: input.values.full === true,
    narrower: '--range',
  });
}
