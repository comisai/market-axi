// Financial statements from the fundamentals time series: one line per item,
// one column per period, in the company's reporting currency. Yahoo leaves
// some series empty (total revenue among them); total revenue then comes from
// the income statement history, and every item still missing is named.

import type { CommandInput } from '../cli/table.ts';
import { list, num, obj, str, utcDate } from '../values.ts';
import {
  choiceFlag,
  client,
  listOutput,
  type Row,
  SOURCE,
  symbolArg,
} from './common.ts';
import { summary } from './company.ts';

export const STATEMENTS = {
  income: [
    'TotalRevenue',
    'OperatingRevenue',
    'CostOfRevenue',
    'GrossProfit',
    'ResearchAndDevelopment',
    'SellingGeneralAndAdministration',
    'OperatingExpense',
    'OperatingIncome',
    'EBITDA',
    'EBIT',
    'InterestExpense',
    'PretaxIncome',
    'TaxProvision',
    'NetIncome',
    'NetIncomeCommonStockholders',
    'BasicEPS',
    'DilutedEPS',
    'DilutedAverageShares',
  ],
  balance: [
    'TotalAssets',
    'CurrentAssets',
    'CashAndCashEquivalents',
    'CashCashEquivalentsAndShortTermInvestments',
    'AccountsReceivable',
    'Inventory',
    'NetPPE',
    'Goodwill',
    'TotalLiabilitiesNetMinorityInterest',
    'CurrentLiabilities',
    'AccountsPayable',
    'TotalDebt',
    'LongTermDebt',
    'NetDebt',
    'StockholdersEquity',
    'WorkingCapital',
    'TangibleBookValue',
    'OrdinarySharesNumber',
  ],
  cash: [
    'OperatingCashFlow',
    'CapitalExpenditure',
    'FreeCashFlow',
    'InvestingCashFlow',
    'FinancingCashFlow',
    'RepurchaseOfCapitalStock',
    'CashDividendsPaid',
    'IssuanceOfDebt',
    'RepaymentOfDebt',
    'DepreciationAndAmortization',
    'StockBasedCompensation',
    'ChangeInWorkingCapital',
    'EndCashPosition',
  ],
} as const;

type Statement = keyof typeof STATEMENTS;

/** CashAndCashEquivalents as "cash and cash equivalents". */
export function itemName(type: string): string {
  return type
    .replace(/EBITDA|EBIT|EPS|PPE/g, (m) => ` ${m} `)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w, i) =>
      /^(EBITDA|EBIT|EPS|PPE)$/.test(w)
        ? w
        : i === 0
          ? w[0] + w.slice(1).toLowerCase()
          : w.toLowerCase(),
    )
    .join(' ');
}

export async function financials(input: CommandInput): Promise<string> {
  const symbol = symbolArg(input.positionals[0]);
  const statement = choiceFlag<Statement>(
    input.values.statement,
    'statement',
    ['income', 'balance', 'cash'],
    'income',
  );
  const quarterly = input.values.quarterly === true;
  const prefix = quarterly ? 'quarterly' : 'annual';
  const items = STATEMENTS[statement];
  const c = client(input);
  const now = Math.floor(Date.now() / 1000);
  const years = quarterly ? 2 : 6;
  const json = await c.get({
    host: 'query1',
    path: `/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}`,
    query: {
      type: items.map((t) => `${prefix}${t}`).join(','),
      period1: now - years * 366 * 86_400,
      period2: now,
    },
    what: `the ${symbol} ${statement} statement`,
  });
  const values = new Map<string, Map<string, number>>();
  let currency: string | undefined;
  for (const r of list(obj(obj(json).timeseries).result).map(obj)) {
    const type = str(list(obj(r.meta).type)[0]);
    if (!type) continue;
    const item = type.slice(prefix.length);
    for (const point of list(r[type]).map(obj)) {
      const date = str(point.asOfDate);
      const value = num(obj(point.reportedValue).raw);
      if (!date || value === null) continue;
      currency ??= str(point.currencyCode);
      const byDate = values.get(item) ?? new Map<string, number>();
      byDate.set(date, value);
      values.set(item, byDate);
    }
  }
  const notes: string[] = [];
  if (statement === 'income' && !values.get('TotalRevenue')?.size) {
    // Yahoo returns this series empty; the statement history still has it.
    try {
      const module = quarterly
        ? 'incomeStatementHistoryQuarterly'
        : 'incomeStatementHistory';
      const s = await summary(c, symbol, [module]);
      // Both modules keep their rows under incomeStatementHistory.
      const rows = list(obj(s[module]).incomeStatementHistory).map(obj);
      const byDate = new Map<string, number>();
      for (const row of rows) {
        const date = utcDate(row.endDate);
        const value = num(row.totalRevenue);
        if (date && value !== null) byDate.set(date, value);
      }
      if (byDate.size) {
        values.set('TotalRevenue', byDate);
        notes.push('Total revenue comes from the income statement history.');
      }
    } catch {
      notes.push('Total revenue could not be read from the statement history.');
    }
  }
  const dates = [...new Set([...values.values()].flatMap((m) => [...m.keys()]))]
    .sort()
    .reverse();
  if (!dates.length)
    return listOutput({
      key: 'items',
      summary: `0 ${statement} items for ${symbol}`,
      head: {
        symbol,
        note: 'Yahoo has no statement figures for this symbol. Funds, indices and currencies have none.',
      },
      rows: [],
      columns: ['item'],
      help: [`Run \`market-axi stats ${symbol}\` for headline figures`],
      full: false,
      narrower: '--statement',
    });
  const full = input.values.full === true;
  const periods = full ? dates : dates.slice(0, 4);
  const rows: Row[] = [];
  const missing: string[] = [];
  for (const item of items) {
    const byDate = values.get(item);
    if (!byDate?.size) {
      missing.push(itemName(item));
      continue;
    }
    const row: Row = { item: itemName(item) };
    for (const d of periods) row[d] = byDate.get(d) ?? null;
    rows.push(row);
  }
  return listOutput({
    key: 'items',
    summary: `${rows.length} ${statement} items, ${periods.length} ${quarterly ? 'quarters' : 'years'}, latest first`,
    head: {
      symbol,
      statement,
      currency: currency ?? null,
      unit: 'whole currency units; EPS per share; shares as counts',
      ...(missing.length ? { missing: missing.join(', ') } : {}),
      ...(notes.length ? { note: notes.join(' ') } : {}),
      ...(!full && dates.length > periods.length
        ? {
            more_periods: `${dates.length - periods.length} older, with --full`,
          }
        : {}),
      source: SOURCE,
    },
    rows,
    columns: ['item', ...periods],
    help: [
      `Run \`market-axi financials ${symbol} --statement ${statement === 'income' ? 'balance' : statement === 'balance' ? 'cash' : 'income'}${quarterly ? ' --quarterly' : ''}\` for the ${statement === 'income' ? 'balance sheet' : statement === 'balance' ? 'cash flow' : 'income statement'}`,
      quarterly
        ? `Run \`market-axi financials ${symbol} --statement ${statement}\` for years`
        : `Run \`market-axi financials ${symbol} --statement ${statement} --quarterly\` for quarters`,
    ],
    full,
    narrower: 'one --statement at a time',
  });
}
