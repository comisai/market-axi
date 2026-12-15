// Dispatch: home view with no command, help and version, then one command.
// Everything goes to stdout. Exit codes: 0 ok, 1 error, 2 usage.

import { encode } from '@toon-format/toon';
import { check } from '../commands/check.ts';
import {
  analysts,
  earnings,
  holders,
  insiders,
  profile,
  stats,
} from '../commands/company.ts';
import { news, screen, search } from '../commands/discover.ts';
import { financials } from '../commands/financials.ts';
import { dividends, history } from '../commands/history.ts';
import { options } from '../commands/options.ts';
import {
  DESCRIPTION,
  home,
  markets,
  quote,
  trending,
} from '../commands/quotes.ts';
import { AxiError, usage } from '../errors.ts';
import { errorText, helpBlock } from '../output/toon.ts';
import { VERSION } from '../version.ts';
import { parseCommand } from './parse.ts';
import {
  BIN,
  type CommandSpec,
  commandName,
  type FlagSpec,
  type Io,
  usageLine,
} from './table.ts';

const FULL: FlagSpec = {
  type: 'boolean',
  summary: 'Every row and field, without the size limit',
};
const LIMIT = (summary: string): FlagSpec => ({
  type: 'string',
  value: '<n>',
  summary,
});
const FIELDS = (names: string): FlagSpec => ({
  type: 'string',
  value: '<a,b>',
  summary: `Columns to show: ${names}`,
});
const SYMBOL = { name: '<symbol>', required: true } as const;
const REGION: FlagSpec = {
  type: 'string',
  value: '<code>',
  summary: 'US (default), GB, AU, CA, DE, FR, IT, ES, HK, IN, SG, TW, BR or NZ',
};
const RANGE: FlagSpec = {
  type: 'string',
  value: '<range>',
  summary: '1d, 5d, 1mo (default), 3mo, 6mo, ytd, 1y, 2y, 5y, 10y or max',
};

export const COMMANDS: readonly CommandSpec[] = [
  {
    name: '',
    args: [],
    flags: {},
    summary: 'Home view: the US market summary and next steps',
    run: home,
  },
  {
    name: 'quote',
    args: [{ name: '<symbol>', required: true, variadic: true }],
    flags: {
      fields: FIELDS(
        'symbol, name, price, change, change_pct, currency, time, state, delay_min, exchange, type, prev_close, open, day_low, day_high, volume, avg_volume, market_cap, pe, forward_pe, eps, eps_currency, dividend_yield_pct, year_low, year_high, year_change_pct, post_price, post_change_pct, pre_price, pre_change_pct, quoted_currency',
      ),
      full: FULL,
    },
    summary:
      'Prices now for up to 99 symbols, such as AAPL TEVA.TA ^GSPC ILS=X',
    run: quote,
  },
  {
    name: 'history',
    args: [SYMBOL],
    flags: {
      range: RANGE,
      interval: {
        type: 'string',
        value: '<interval>',
        summary:
          '1d (default), 1wk, 1mo, 3mo, 5d, or intraday 1m to 90m and 1h for recent days',
      },
      from: {
        type: 'string',
        value: '<YYYY-MM-DD>',
        summary: "First day, in the exchange's calendar (instead of --range)",
      },
      to: {
        type: 'string',
        value: '<YYYY-MM-DD>',
        summary: 'Last day, included',
      },
      events: { type: 'boolean', summary: 'Also list dividends and splits' },
      limit: LIMIT('Latest bars to show, default 30'),
      fields: FIELDS(
        'date, close, change_pct, volume, open, high, low, adj_close',
      ),
      out: {
        type: 'string',
        value: '<path.csv|path.jsonl>',
        summary: 'Write every bar with every column to a file',
      },
      force: { type: 'boolean', summary: 'With --out: replace the file' },
      full: FULL,
    },
    summary: 'Price history: daily, weekly, monthly or intraday bars',
    run: history,
  },
  {
    name: 'dividends',
    args: [SYMBOL],
    flags: {
      range: {
        type: 'string',
        value: '<range>',
        summary: '1y, 2y, 5y (default), 10y or max',
      },
      full: FULL,
    },
    summary: 'Dividends and splits, with the last 12 months total',
    run: dividends,
  },
  {
    name: 'profile',
    args: [SYMBOL],
    flags: { full: FULL },
    summary: 'What the company does: sector, industry, size, officers',
    run: profile,
  },
  {
    name: 'stats',
    args: [SYMBOL],
    flags: { full: FULL },
    summary: 'Valuation, margins, finances, trading and analyst targets',
    run: stats,
  },
  {
    name: 'financials',
    args: [SYMBOL],
    flags: {
      statement: {
        type: 'string',
        value: '<income|balance|cash>',
        summary: 'Which statement, default income',
      },
      quarterly: { type: 'boolean', summary: 'Quarters instead of years' },
      full: {
        type: 'boolean',
        summary: 'Every period Yahoo has, not only the latest four',
      },
    },
    summary: 'Income statement, balance sheet or cash flow by year or quarter',
    run: financials,
  },
  {
    name: 'earnings',
    args: [SYMBOL],
    flags: { full: FULL },
    summary: 'Next earnings date, estimates, and past results against them',
    run: earnings,
  },
  {
    name: 'analysts',
    args: [SYMBOL],
    flags: {
      limit: LIMIT('Rating changes to show, default 10'),
      fields: FIELDS(
        'date, firm, action, to_grade, target, from_grade, target_action',
      ),
      full: FULL,
    },
    summary: 'Consensus, price targets and recent rating changes',
    run: analysts,
  },
  {
    name: 'holders',
    args: [SYMBOL],
    flags: {
      funds: {
        type: 'boolean',
        summary: 'The largest funds instead of institutions',
      },
      limit: LIMIT('Holders to show, default 10'),
      fields: FIELDS('holder, pct, shares, value, reported, change_pct'),
      full: FULL,
    },
    summary: 'Largest institutional or fund holders, and insider share',
    run: holders,
  },
  {
    name: 'insiders',
    args: [SYMBOL],
    flags: {
      limit: LIMIT('Transactions to show, default 15'),
      fields: FIELDS('date, name, relation, shares, text, value, ownership'),
      full: FULL,
    },
    summary: 'Insider purchases, sales and grants, newest first',
    run: insiders,
  },
  {
    name: 'options',
    args: [SYMBOL],
    flags: {
      expiry: {
        type: 'string',
        value: '<YYYY-MM-DD>',
        summary: 'Expiry date, default the nearest',
      },
      side: {
        type: 'string',
        value: '<calls|puts|both>',
        summary: 'Which side, default both',
      },
      near: LIMIT('Strikes nearest the price on each side, default 6'),
      all: { type: 'boolean', summary: 'Every strike' },
      fields: FIELDS(
        'side, strike, bid, ask, last, iv_pct, volume, open_interest, change_pct, in_the_money, contract, last_trade',
      ),
      full: FULL,
    },
    summary: 'An options chain for one expiry',
    run: options,
  },
  {
    name: 'search',
    args: [{ name: '<text>', required: true, variadic: true }],
    flags: {
      limit: LIMIT('Matches to show, default 8'),
      fields: FIELDS('symbol, name, type, exchange, sector, industry'),
      full: FULL,
    },
    summary: 'Find a symbol by company name or symbol',
    run: search,
  },
  {
    name: 'news',
    args: [{ name: '<symbol-or-text>', required: true, variadic: true }],
    flags: {
      limit: LIMIT('Headlines to show, default 8'),
      fields: FIELDS('time, title, publisher, link, tickers'),
      full: FULL,
    },
    summary: 'Recent headlines about a symbol or a topic',
    run: news,
  },
  {
    name: 'screen',
    args: [{ name: '<screen>', required: false }],
    flags: {
      limit: LIMIT('Matches to show, default 15'),
      fields: FIELDS(
        'symbol, name, price, change_pct, volume, currency, market_cap, exchange',
      ),
      full: FULL,
    },
    summary: "Yahoo's ready-made lists, such as day_gainers; none lists them",
    run: screen,
  },
  {
    name: 'trending',
    args: [],
    flags: {
      region: REGION,
      limit: LIMIT('Symbols to show, default 10'),
      full: FULL,
    },
    summary: 'The symbols most looked up now, with prices',
    run: trending,
  },
  {
    name: 'markets',
    args: [],
    flags: {
      region: REGION,
      fields: FIELDS(
        'symbol, name, price, change_pct, time, change, currency, state, exchange',
      ),
      full: FULL,
    },
    summary: "A region's main indices, rates, commodities and currencies",
    run: markets,
  },
  {
    name: 'check',
    args: [],
    flags: {},
    summary: 'Test each kind of request against Yahoo and say what fails',
    run: check,
  },
  {
    name: 'help',
    args: [{ name: '<command>', required: false }],
    flags: {},
    summary: 'List the commands, or show one command',
    run: async () => '',
  },
];

const HOME = COMMANDS[0] as CommandSpec;
const HELP_FLAGS = new Set(['--help', '-h']);
const VERSION_FLAGS = new Set(['--version', '-v', '-V']);

export function topHelp(): string {
  return `${encode({
    description: DESCRIPTION,
    usage: `${BIN} [command] [flags]`,
    commands: COMMANDS.map((c) => ({
      command: commandName(c),
      summary: c.summary,
    })),
    settings:
      'No account or key. COMIS_DEADLINE (epoch ms; a command defaults to 25 s); XDG_CACHE_HOME for the saved session; HTTPS_PROXY with NODE_USE_ENV_PROXY=1',
  })}\n${helpBlock([`Run \`${BIN} help <command>\` for its flags`])}`;
}

export function commandHelp(spec: CommandSpec): string {
  const flags = Object.entries(spec.flags).map(([name, f]) => ({
    flag:
      f.type === 'string' ? `--${name} ${f.value ?? '<value>'}` : `--${name}`,
    summary: f.multiple ? `${f.summary} (repeatable)` : f.summary,
  }));
  return `${encode({
    command: commandName(spec),
    summary: spec.summary,
    usage: usageLine(spec),
    ...(flags.length ? { flags } : {}),
  })}\n`;
}

function find(name: string): CommandSpec | undefined {
  return COMMANDS.find((c) => c.name === name && c.name !== '');
}

function unknownCommand(name: string): AxiError {
  const shown = /^[a-z][a-z-]{0,30}$/.test(name)
    ? `\`${name}\``
    : 'that command';
  const list = COMMANDS.filter((c) => c.name).map((c) => c.name);
  return usage(`Unknown command ${shown}. Commands: ${list.join(', ')}.`);
}

export async function main(argv: string[], io: Io): Promise<number> {
  let spec: CommandSpec = HOME;
  let usageText = `${BIN} [command] [flags]`;
  try {
    const first = argv[0];
    if (argv.length === 1 && first && VERSION_FLAGS.has(first)) {
      io.stdout(`${VERSION}\n`);
      return 0;
    }
    if (argv.length === 1 && first && HELP_FLAGS.has(first)) {
      io.stdout(topHelp());
      return 0;
    }
    let rest = argv;
    if (first && !first.startsWith('-')) {
      const found = find(first);
      if (!found) throw unknownCommand(first);
      spec = found;
      rest = argv.slice(1);
    }
    usageText = usageLine(spec);
    const beforeTerminator = rest.includes('--')
      ? rest.slice(0, rest.indexOf('--'))
      : rest;
    if (beforeTerminator.some((a) => HELP_FLAGS.has(a))) {
      io.stdout(commandHelp(spec));
      return 0;
    }
    const parsed = parseCommand(spec, rest);
    if (spec.name === 'help') {
      const target = parsed.positionals[0];
      if (!target) {
        io.stdout(topHelp());
        return 0;
      }
      const found = find(target);
      if (!found) throw unknownCommand(target);
      io.stdout(commandHelp(found));
      return 0;
    }
    io.stdout(await spec.run({ ...parsed, io }));
    return 0;
  } catch (error) {
    const axi =
      error instanceof AxiError
        ? error
        : new AxiError(
            'internal_error',
            'market-axi failed unexpectedly. Run the command once more; if it fails again, report it.',
          );
    io.stdout(errorText(axi, usageText));
    return axi.exitCode;
  }
}
