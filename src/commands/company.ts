// Company figures from quoteSummary: profile, stats, holders, insiders,
// earnings and analysts. Prices are in the trading currency (in its major
// unit); statement figures are in the company's reporting currency.

import type { CommandInput } from '../cli/table.ts';
import { AxiError } from '../errors.ts';
import type { Client } from '../http.ts';
import {
  fractionPct,
  list,
  localTime,
  major,
  money,
  num,
  obj,
  perShare,
  round,
  str,
  utcDate,
} from '../values.ts';
import {
  client,
  columnsFlag,
  countLine,
  intFlag,
  listOutput,
  type Row,
  recordOutput,
  SOURCE,
  symbolArg,
} from './common.ts';

export async function summary(
  c: Client,
  symbol: string,
  modules: readonly string[],
): Promise<Record<string, unknown>> {
  const json = await c.get({
    host: 'query2',
    path: `/v10/finance/quoteSummary/${encodeURIComponent(symbol)}`,
    query: { modules: modules.join(','), formatted: 'false' },
    session: true,
    what: symbol,
  });
  const result = list(obj(obj(json).quoteSummary).result)[0];
  if (!result || typeof result !== 'object')
    throw new AxiError(
      'shape_changed',
      "Yahoo's summary answer has no result. Its interface may have changed; run `market-axi check`.",
    );
  return result as Record<string, unknown>;
}

const help = (symbol: string, ...lines: string[]) =>
  lines.map((l) => l.replaceAll('<symbol>', symbol));

export async function profile(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const s = await summary(client(input), symbol, [
    'assetProfile',
    'price',
    'quoteType',
  ]);
  const p = obj(s.assetProfile);
  const price = obj(s.price);
  const type = obj(s.quoteType);
  const officers = list(p.companyOfficers)
    .map(obj)
    .slice(0, 5)
    .map((o) => ({ name: str(o.name), title: str(o.title) }));
  const doc: Row = {
    symbol,
    name: str(price.longName) ?? str(price.shortName),
    type: str(type.quoteType) ?? str(price.quoteType),
    exchange: str(price.exchangeName),
    currency: money(price.currency).currency,
    sector: str(p.sectorDisp) ?? str(p.sector),
    industry: str(p.industryDisp) ?? str(p.industry),
    country: str(p.country),
    city: str(p.city),
    employees: num(p.fullTimeEmployees),
    website: str(p.website),
    summary: str(p.longBusinessSummary),
    officers: input.values.full === true ? officers : officers.slice(0, 3),
    source: SOURCE,
  };
  if (!doc.sector && !doc.summary && !doc.name)
    throw new AxiError(
      'no_data',
      `Yahoo has no profile for ${symbol}. Funds, indices and currencies often have none.`,
    );
  return recordOutput(doc, input.values.full === true, 'market-axi profile');
}

export async function stats(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const s = await summary(client(input), symbol, [
    'price',
    'summaryDetail',
    'defaultKeyStatistics',
    'financialData',
    'quoteType',
  ]);
  const p = obj(s.price);
  const d = obj(s.summaryDetail);
  const k = obj(s.defaultKeyStatistics);
  const f = obj(s.financialData);
  const m = money(p.currency ?? d.currency, p.priceHint ?? d.priceHint);
  const reporting = str(f.financialCurrency) ?? m.currency;
  const sameCurrency = !reporting || reporting === m.currency;
  const doc: Row = {
    symbol,
    name: str(p.longName) ?? str(p.shortName),
    price: {
      price: major(p.regularMarketPrice, m),
      change_pct: fractionPct(p.regularMarketChangePercent),
      currency: m.currency,
      time: localTime(p.regularMarketTime, null),
      state: str(p.marketState),
      ...(m.quoted ? { quoted_in: m.quoted } : {}),
    },
    valuation: {
      market_cap: num(p.marketCap ?? d.marketCap),
      enterprise_value: num(k.enterpriseValue),
      pe: sameCurrency ? round(num(d.trailingPE)) : null,
      forward_pe: sameCurrency ? round(num(d.forwardPE ?? k.forwardPE)) : null,
      peg: round(num(k.pegRatio)),
      price_to_book: sameCurrency ? round(num(k.priceToBook)) : null,
      price_to_sales: round(num(d.priceToSalesTrailing12Months)),
      ev_to_revenue: round(num(k.enterpriseToRevenue)),
      ev_to_ebitda: round(num(k.enterpriseToEbitda)),
      ...(sameCurrency
        ? {}
        : {
            note: `Prices are in ${m.currency}, statements in ${reporting}; ratios that mix them are left out.`,
          }),
    },
    per_share: {
      currency: reporting,
      eps: perShare(k.trailingEps),
      forward_eps: perShare(k.forwardEps),
      book_value: perShare(k.bookValue),
      revenue: perShare(f.revenuePerShare),
      cash: perShare(f.totalCashPerShare),
    },
    dividends: {
      rate: num(d.dividendRate),
      yield_pct: fractionPct(d.dividendYield),
      payout_ratio_pct: fractionPct(d.payoutRatio),
      ex_date: utcDate(d.exDividendDate),
      five_year_avg_yield_pct: round(num(d.fiveYearAvgDividendYield)),
    },
    range: {
      day_low: major(d.dayLow, m),
      day_high: major(d.dayHigh, m),
      year_low: major(d.fiftyTwoWeekLow, m),
      year_high: major(d.fiftyTwoWeekHigh, m),
      year_change_pct: fractionPct(k['52WeekChange']),
      avg_50_day: major(d.fiftyDayAverage, m),
      avg_200_day: major(d.twoHundredDayAverage, m),
    },
    profitability: {
      gross_margin_pct: fractionPct(f.grossMargins),
      operating_margin_pct: fractionPct(f.operatingMargins),
      profit_margin_pct: fractionPct(f.profitMargins),
      return_on_equity_pct: fractionPct(f.returnOnEquity),
      return_on_assets_pct: fractionPct(f.returnOnAssets),
      revenue_growth_pct: fractionPct(f.revenueGrowth),
      earnings_growth_pct: fractionPct(f.earningsGrowth),
    },
    finances: {
      currency: reporting,
      revenue: num(f.totalRevenue),
      ebitda: num(f.ebitda),
      total_cash: num(f.totalCash),
      total_debt: num(f.totalDebt),
      debt_to_equity: round(num(f.debtToEquity)),
      current_ratio: round(num(f.currentRatio)),
      free_cash_flow: num(f.freeCashflow),
      operating_cash_flow: num(f.operatingCashflow),
    },
    trading: {
      volume: num(d.volume),
      avg_volume: num(d.averageVolume),
      beta: round(num(d.beta ?? k.beta)),
      shares_outstanding: num(k.sharesOutstanding),
      float: num(k.floatShares),
      short_pct_float: fractionPct(k.shortPercentOfFloat),
      short_ratio: round(num(k.shortRatio)),
    },
    analysts: {
      recommendation:
        str(f.recommendationKey) === 'none'
          ? 'no coverage'
          : str(f.recommendationKey),
      mean: round(num(f.recommendationMean)),
      opinions: num(f.numberOfAnalystOpinions),
      target_mean: major(f.targetMeanPrice, m),
      target_low: major(f.targetLowPrice, m),
      target_high: major(f.targetHighPrice, m),
    },
    source: SOURCE,
  };
  // The time comes with the exchange's zone from the price module.
  (doc.price as Row).time = localTime(
    p.regularMarketTime,
    p.exchangeTimezoneName ?? obj(s.quoteType).timeZoneFullName,
  );
  return recordOutput(doc, input.values.full === true, 'market-axi stats');
}

export async function holders(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const funds = input.values.funds === true;
  const limit = intFlag(input.values.limit, 'limit', 10, 1, 50);
  const s = await summary(client(input), symbol, [
    'majorHoldersBreakdown',
    funds ? 'fundOwnership' : 'institutionOwnership',
  ]);
  const b = obj(s.majorHoldersBreakdown);
  const ownership = obj(funds ? s.fundOwnership : s.institutionOwnership);
  const rows = list(ownership.ownershipList)
    .map(obj)
    .map((o) => ({
      holder: str(o.organization),
      pct: fractionPct(o.pctHeld),
      shares: num(o.position),
      value: num(o.value),
      reported: str(obj(o.reportDate).fmt) ?? utcDate(o.reportDate),
      change_pct: fractionPct(o.pctChange),
    }));
  return listOutput({
    key: funds ? 'funds' : 'institutions',
    summary: countLine(
      Math.min(limit, rows.length),
      rows.length,
      funds ? 'fund' : 'institution',
    ),
    head: {
      symbol,
      insiders_pct: fractionPct(b.insidersPercentHeld),
      institutions_pct: fractionPct(b.institutionsPercentHeld),
      institutions_float_pct: fractionPct(b.institutionsFloatPercentHeld),
      institutions: num(b.institutionsCount),
      source: SOURCE,
    },
    rows: rows.slice(0, limit),
    columns: columnsFlag(
      input.values.fields,
      ['holder', 'pct', 'shares', 'reported'],
      ['holder', 'pct', 'shares', 'value', 'reported', 'change_pct'],
    ),
    help: help(
      symbol,
      funds
        ? 'Run `market-axi holders <symbol>` for institutions'
        : 'Run `market-axi holders <symbol> --funds` for the largest funds',
      'Run `market-axi insiders <symbol>` for insider buying and selling',
    ),
    full: input.values.full === true,
    narrower: '--limit',
  });
}

export async function insiders(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const limit = intFlag(input.values.limit, 'limit', 15, 1, 200);
  const s = await summary(client(input), symbol, ['insiderTransactions']);
  const rows = list(obj(s.insiderTransactions).transactions)
    .map(obj)
    .map((t) => ({
      date: str(obj(t.startDate).fmt) ?? utcDate(t.startDate),
      name: str(t.filerName),
      relation: str(t.filerRelation),
      shares: num(t.shares),
      text: str(t.transactionText),
      value: num(t.value),
      ownership: str(t.ownership),
    }));
  const shown = rows.slice(0, limit);
  return listOutput({
    key: 'transactions',
    summary: rows.length
      ? `${countLine(shown.length, rows.length, 'transaction')}, newest first`
      : `0 insider transactions for ${symbol}`,
    head: { symbol, source: SOURCE },
    rows: shown,
    columns: columnsFlag(
      input.values.fields,
      ['date', 'name', 'relation', 'shares', 'text'],
      ['date', 'name', 'relation', 'shares', 'text', 'value', 'ownership'],
    ),
    help: help(
      symbol,
      'Run `market-axi holders <symbol>` for the largest holders',
    ),
    full: input.values.full === true,
    narrower: '--limit',
  });
}

export async function earnings(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const s = await summary(client(input), symbol, [
    'calendarEvents',
    'earningsHistory',
    'earningsTrend',
    'price',
  ]);
  const cal = obj(obj(s.calendarEvents).earnings);
  const reporting =
    str(list(obj(s.earningsHistory).history).map(obj)[0]?.currency) ?? null;
  const history = list(obj(s.earningsHistory).history)
    .map(obj)
    .map((h) => ({
      quarter: str(obj(h.quarter).fmt) ?? utcDate(h.quarter),
      eps_actual: perShare(h.epsActual),
      eps_estimate: perShare(h.epsEstimate),
      surprise_pct: fractionPct(h.surprisePercent),
    }));
  const estimates = list(obj(s.earningsTrend).trend)
    .map(obj)
    .map((t) => ({
      period: str(t.period),
      end: str(t.endDate),
      eps_avg: perShare(obj(t.earningsEstimate).avg),
      revenue_avg: num(obj(t.revenueEstimate).avg),
      growth_pct: fractionPct(t.growth),
      analysts: num(obj(t.earningsEstimate).numberOfAnalysts),
    }));
  const next = list(cal.earningsDate).map((d) => utcDate(d));
  const doc: Row = {
    symbol,
    name: str(obj(s.price).longName) ?? str(obj(s.price).shortName),
    currency: reporting,
    next: {
      date: next.filter(Boolean).join(' to ') || null,
      estimated: cal.isEarningsDateEstimate === true,
      eps_estimate: perShare(cal.earningsAverage),
      eps_low: perShare(cal.earningsLow),
      eps_high: perShare(cal.earningsHigh),
      revenue_estimate: num(cal.revenueAverage),
    },
    history,
    estimates,
    source: SOURCE,
  };
  if (!history.length && !estimates.length && !next.length)
    throw new AxiError(
      'no_data',
      `Yahoo has no earnings figures for ${symbol}. Funds, indices and currencies have none.`,
    );
  return recordOutput(doc, input.values.full === true, 'market-axi earnings');
}

export async function analysts(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const limit = intFlag(input.values.limit, 'limit', 10, 1, 100);
  const s = await summary(client(input), symbol, [
    'recommendationTrend',
    'upgradeDowngradeHistory',
    'financialData',
    'price',
  ]);
  const f = obj(s.financialData);
  const m = money(obj(s.price).currency);
  const trend = list(obj(s.recommendationTrend).trend)
    .map(obj)
    .map((t) => ({
      period: str(t.period),
      buy: (num(t.strongBuy) ?? 0) + (num(t.buy) ?? 0),
      hold: num(t.hold),
      sell: (num(t.sell) ?? 0) + (num(t.strongSell) ?? 0),
    }));
  const changes = list(obj(s.upgradeDowngradeHistory).history)
    .map(obj)
    .map((h) => ({
      date: utcDate(h.epochGradeDate),
      firm: str(h.firm),
      action: str(h.action),
      to_grade: str(h.toGrade),
      target: major(h.currentPriceTarget, m) || null,
      from_grade: str(h.fromGrade),
      target_action: str(h.priceTargetAction),
    }));
  return listOutput({
    key: 'changes',
    summary: changes.length
      ? `${countLine(Math.min(limit, changes.length), changes.length, 'rating change')}, newest first`
      : `0 rating changes for ${symbol}`,
    head: {
      symbol,
      consensus: str(f.recommendationKey),
      mean: round(num(f.recommendationMean)),
      scale: '1 strong buy to 5 strong sell',
      opinions: num(f.numberOfAnalystOpinions),
      currency: m.currency,
      target_mean: major(f.targetMeanPrice, m),
      target_median: major(f.targetMedianPrice, m),
      target_low: major(f.targetLowPrice, m),
      target_high: major(f.targetHighPrice, m),
      trend,
      latest_change: changes[0]?.date ?? null,
      source: SOURCE,
    },
    rows: changes.slice(0, limit),
    columns: columnsFlag(
      input.values.fields,
      ['date', 'firm', 'action', 'to_grade', 'target'],
      [
        'date',
        'firm',
        'action',
        'to_grade',
        'target',
        'from_grade',
        'target_action',
      ],
    ),
    help: help(
      symbol,
      'Run `market-axi earnings <symbol>` for estimates against results',
      'Run `market-axi stats <symbol>` for valuation',
    ),
    full: input.values.full === true,
    narrower: '--limit',
  });
}
