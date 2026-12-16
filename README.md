# market-axi

A read-only command-line tool that lets AI agents read market data from Yahoo Finance: quotes, price history, dividends, company profiles, key statistics, financial statements, earnings, analyst ratings, holders, insider trades, options chains, search, news and ready-made screens. It is an [AXI](https://github.com/kunchenguid/axi): every answer is compact [TOON](https://github.com/toon-format/toon) on stdout, sized for a model's context, with the next useful commands at the end. Built for [Comis](https://github.com/comisai), and usable on its own.

**Unofficial.** market-axi reads the public web endpoints that Yahoo Finance's own pages use. It is not made, endorsed or supported by Yahoo, and Yahoo publishes no API for them. Yahoo's terms of service do not permit automated collection without its permission; using market-axi is the user's decision and risk. Data is for information, not advice, and some exchanges' quotes are delayed.

## How it behaves

- **It names itself honestly.** Every request says `Mozilla/5.0 (compatible; market-axi/<version>; +https://github.com/comisai/market-axi)`. It never imitates a browser, never rotates addresses, identities or sessions, and never signs in to Yahoo.
- **It is light.** One request at a time, at least a quarter of a second apart. A quote of up to 99 symbols is one request.
- **It stops when told to.** On a 429 it stops, saves how long to wait, and every later command of that kind refuses at once with the wait in seconds.
- **It keeps its session.** The cookie and crumb Yahoo issues are needed only for quotes, summaries and options. They are fetched once and kept in `$XDG_CACHE_HOME/market-axi/session.json` (owner-only). A stale crumb is renewed once.
- **It shows units plainly.** Prices Yahoo sends in a minor unit (London pence `GBp`, Johannesburg cents `ZAc`, Tel Aviv agorot `ILA`) are shown in the major unit, and the answer says so. Times are each exchange's local time with its offset. A P/E that divides a price in one currency by earnings in another is left out, and the answer says why.
- **It shows usual decimals.** A price shows the decimals Yahoo declares for its symbol, so a share shows two and a currency pair four. A price below one keeps four significant digits.
- **It names what is missing.** When Yahoo returns an empty series, the answer lists it instead of printing blanks.

## Install

```sh
npm install -g market-axi
market-axi
```

Node 22.18 or later. The only runtime dependency is the official TOON encoder.

## Commands

| Command | What it reads |
| --- | --- |
| `market-axi` | Home view: the US market summary |
| `quote <symbol>...` | Prices now, up to 99 symbols: `AAPL TEVA.TA ^GSPC ILS=X BTC-USD GC=F` |
| `history <symbol>` | Bars by `--range` or `--from`/`--to`, `--interval` 1d, 1wk, 1mo or intraday; `--events`; `--out file.csv` |
| `dividends <symbol>` | Dividends and splits with the last 12 months' total |
| `profile <symbol>` | Sector, industry, employees, website, summary, officers |
| `stats <symbol>` | Valuation, per-share figures, margins, finances, trading, analyst targets |
| `financials <symbol>` | `--statement income`, `balance` or `cash`, by year or `--quarterly` |
| `earnings <symbol>` | Next date and estimates, and past results against estimates |
| `analysts <symbol>` | Consensus, targets, monthly trend and rating changes |
| `holders <symbol>` | Largest institutions, or `--funds` |
| `insiders <symbol>` | Insider transactions |
| `options <symbol>` | One expiry's chain, nearest strikes first: `--expiry`, `--side`, `--near`, `--all` |
| `search <text>` | Find a symbol |
| `news <symbol-or-text>` | Headlines, marked as third-party text |
| `screen [<id>]` | Yahoo's ready-made lists: `day_gainers`, `most_actives`, `undervalued_growth_stocks` and 17 more |
| `trending` | The symbols most looked up now, priced |
| `markets` | A region's indices, rates, commodities and currencies |
| `check` | A live self-test of each kind of request |

`market-axi help <command>` shows a command's flags. Lists take `--fields`, `--limit` and `--full`. Exit codes: 0 done, 1 error, 2 bad usage. Errors are TOON records with `message`, `code` and `usage` first.

```text
$ market-axi quote AAPL TEVA.TA VOD.L
summary: 3 quotes
times: each exchange's local time
units: "Yahoo quotes some prices in a minor unit (pence, cents, agorot); shown here in the major unit: TEVA.TA ILA as ILS, VOD.L GBp as GBP."
delayed: "AAPL, TEVA.TA, VOD.L: 15 min"
source: "Yahoo Finance, unofficial; not affiliated with Yahoo. Information, not advice."
quotes[3]{symbol,price,change_pct,currency,time}:
  AAPL,327.68,-1.5,USD,"2026-12-15T16:00-05:00"
  TEVA.TA,133.3,4.3,ILS,"2026-12-15T17:25+02:00"
  VOD.L,1.2,0.42,GBP,"2026-12-15T17:15+00:00"
help[3]:
  - Run `market-axi history AAPL --range 1y` for its price history
  - Run `market-axi stats AAPL` for valuation and key figures
  - "Run `market-axi quote <symbols> --fields symbol,name,price,change_pct,market_cap` for other columns"
```

## Settings

There is no account and no key.

| Variable | Use |
| --- | --- |
| `COMIS_DEADLINE` | Epoch milliseconds by which a command must finish; without it, 25 seconds |
| `XDG_CACHE_HOME` | Where the session file lives; default `~/.cache` |
| `HTTPS_PROXY` with `NODE_USE_ENV_PROXY=1` | Send requests through a proxy, as Comis does through its Gate |

## In Comis

Comis ships market-axi in its apps pack with a `market-data` skill. Workbenches whose Gate profile reads the web reach Yahoo directly. For other profiles, the owner adds the apps pack's Gate template, `templates/yahoo-finance.yaml`, to the Gate. The Gate then sets the User-Agent and refuses every write.

## Development

```sh
npm ci --ignore-scripts
npm run check        # types, lint, unit, contract and AXI tests against a fake Yahoo
npm run build && npm run test:dist && npm run check:package
npm run live         # every command against the real Yahoo, about 45 requests
```

See [docs/](docs/) for the design, the plans, recipes and releasing.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Yahoo and Yahoo Finance are trademarks of Yahoo; this project is not affiliated with Yahoo.
