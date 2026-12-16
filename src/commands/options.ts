// An options chain for one expiry: the strikes nearest the price by default.

import type { CommandInput } from '../cli/table.ts';
import { AxiError, usage } from '../errors.ts';
import {
  isoDate,
  list,
  localTime,
  major,
  money,
  num,
  obj,
  pct,
  round,
  str,
  utcDate,
} from '../values.ts';
import {
  choiceFlag,
  client,
  columnsFlag,
  intFlag,
  listOutput,
  type Row,
  SOURCE,
  symbolArg,
} from './common.ts';

const COLUMNS = [
  'side',
  'strike',
  'bid',
  'ask',
  'last',
  'iv_pct',
  'volume',
  'open_interest',
  'change_pct',
  'in_the_money',
  'contract',
  'last_trade',
] as const;

export async function options(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const v = input.values;
  const side = choiceFlag(v.side, 'side', ['calls', 'puts', 'both'], 'both');
  const near = intFlag(v.near, 'near', 6, 1, 200);
  let expiry: string | undefined;
  if (v.expiry !== undefined) {
    if (typeof v.expiry !== 'string' || !isoDate(v.expiry))
      throw usage('--expiry takes a date as YYYY-MM-DD.');
    expiry = v.expiry;
  }
  const c = client(input);
  const ask = (date?: number) =>
    c.get({
      host: 'query2',
      path: `/v7/finance/options/${encodeURIComponent(symbol)}`,
      query: date ? { date } : {},
      session: true,
      what: `the ${symbol} options`,
    });
  let result = obj(list(obj(obj(await ask()).optionChain).result)[0]);
  const expiries = list(result.expirationDates)
    .map((d) => num(d))
    .filter((d): d is number => d !== null);
  if (!expiries.length)
    throw new AxiError(
      'no_data',
      `Yahoo lists no options for ${symbol}. Only some US-listed stocks, ETFs and indices have them here.`,
    );
  const dates = expiries.map((d) => utcDate(d) as string);
  let chosen = expiries[0] as number;
  if (expiry) {
    const i = dates.indexOf(expiry);
    if (i < 0) {
      const later = dates.filter((d) => d >= expiry);
      throw usage(
        `${symbol} has no options expiring ${expiry}. The nearest are ${(later.length ? later : dates.slice(-3)).slice(0, 5).join(', ')}.`,
      );
    }
    chosen = expiries[i] as number;
    if (i > 0)
      result = obj(list(obj(obj(await ask(chosen)).optionChain).result)[0]);
  }
  const quote = obj(result.quote);
  const m = money(quote.currency, quote.priceHint);
  const underlying = major(quote.regularMarketPrice, m);
  const chain = obj(list(result.options)[0]);
  const rowsOf = (kind: 'calls' | 'puts'): Row[] =>
    list(chain[kind])
      .map(obj)
      .map((o) => ({
        side: kind === 'calls' ? 'call' : 'put',
        strike: num(o.strike),
        bid: num(o.bid),
        ask: num(o.ask),
        last: num(o.lastPrice),
        iv_pct: round((num(o.impliedVolatility) ?? 0) * 100),
        volume: num(o.volume),
        open_interest: num(o.openInterest),
        change_pct: pct(o.percentChange),
        in_the_money: o.inTheMoney === true,
        contract: str(o.contractSymbol),
        last_trade: localTime(o.lastTradeDate, quote.exchangeTimezoneName),
      }));
  const pick = (rows: Row[]): Row[] => {
    if (v.all === true || underlying === null) return rows;
    return [...rows]
      .sort(
        (a, b) =>
          Math.abs((a.strike as number) - underlying) -
          Math.abs((b.strike as number) - underlying),
      )
      .slice(0, near)
      .sort((a, b) => (a.strike as number) - (b.strike as number));
  };
  const calls = side === 'puts' ? [] : rowsOf('calls');
  const puts = side === 'calls' ? [] : rowsOf('puts');
  const rows = [...pick(calls), ...pick(puts)];
  const total = calls.length + puts.length;
  return listOutput({
    key: 'contracts',
    summary: `${rows.length} of ${total} contracts for ${utcDate(chosen)}${v.all === true ? '' : `, the ${near} strikes nearest the price on each side`}`,
    head: {
      symbol,
      underlying,
      currency: m.currency,
      price_time: localTime(
        quote.regularMarketTime,
        quote.exchangeTimezoneName,
      ),
      expiry: utcDate(chosen),
      expiries: `${dates.length}: ${dates.slice(0, 8).join(', ')}${dates.length > 8 ? ', …' : ''}`,
      source: SOURCE,
    },
    rows,
    columns: columnsFlag(
      v.fields,
      ['side', 'strike', 'bid', 'ask', 'iv_pct'],
      [...COLUMNS],
    ),
    help: [
      `Run \`market-axi options ${symbol} --expiry ${dates[1] ?? dates[0]}\` for another expiry`,
      `Run \`market-axi options ${symbol} --side calls --near 15 --fields strike,bid,ask,volume,open_interest\` for more strikes`,
    ],
    full: v.full === true,
    narrower: '--near or --side',
  });
}
