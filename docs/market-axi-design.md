# market-axi design

**Status:** built in 0.1.0. Checked against Yahoo on 2026-12-15.

## 1. Purpose

Give an AI agent the market data a person reads on Yahoo Finance: prices now, prices over time, company figures, statements, analysts, holders, options, search, news and screens. The answer is compact TOON sized for a model's context, and every number carries its unit, currency, time and source.

It is a from-scratch AXI for Comis. Comis's other market-data skills (Finnhub, Twelve Data) need an account and a key, and their free plans are narrow. Yahoo needs neither, and it covers many exchanges, Tel Aviv included, with decades of history.

## 2. The terms question

Yahoo publishes no API for these endpoints. Its terms of service do not permit automated collection without its permission, and the API hosts' robots.txt disallows all agents. The Comis owner decided on 2026-12-16 to build and use this tool for personal, low-volume use, knowing that. The design therefore keeps the client honest and light, so it never adds to the problem:

- the README and every answer say "unofficial; not affiliated with Yahoo";
- the name leaves out "Yahoo", as Yahoo's trademark guidance asks.

## 3. Politeness (not negotiable)

1. **Honest identity.** `User-Agent: Mozilla/5.0 (compatible; market-axi/<version>; +https://github.com/comisai/market-axi)`, the form of a well-behaved crawler. Never a browser string, never a changed or rotated one. Yahoo blocks browser strings sent from non-browser clients (measured 2026-12-15).
2. **One request at a time**, at least 250 ms apart, inside a 25-second command budget or the caller's `COMIS_DEADLINE`.
3. **A session only when needed.** Only v7 quote, v10 quoteSummary and v7 options need the cookie and crumb. They are fetched lazily and saved, and reused until the cookie expires or a week passes.
4. **One renewal.** A 401 "Invalid Crumb", "Invalid Cookie" or "unable to access this feature" gets one new session and one retry. Nothing else is retried, except one retry of a 502, 503 or 504 after a second.
5. **Stop on 429.** Save a pause: 75 s for session requests, 15 s for the others (the recovery times measured on 2026-12-15). Refuse later commands of that kind until it passes, without sending anything. Never start a new session, switch hosts or change identity to get around a limit.
6. **No redirects followed.** A consent redirect (EU) is reported as `consent_required`.

## 4. Endpoints

| Command | Endpoint | Session |
| --- | --- | --- |
| home, `markets` | `GET query2 /v6/finance/quote/marketSummary?region=` | no |
| `quote`, `trending` (prices) | `GET query2 /v7/finance/quote?symbols=` (up to 99) | yes |
| `trending` | `GET query2 /v1/finance/trending/{region}` | no |
| `history`, `dividends` | `GET query2 /v8/finance/chart/{symbol}` with `range` or `period1`/`period2`, `interval`, `events=div,split` | no |
| `profile`, `stats`, `earnings`, `analysts`, `holders`, `insiders` | `GET query2 /v10/finance/quoteSummary/{symbol}?modules=&formatted=false` | yes |
| `financials` | `GET query1 /ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}?type=` | no; total revenue falls back to quoteSummary |
| `options` | `GET query2 /v7/finance/options/{symbol}[?date=]` | yes |
| `search`, `news` | `GET query2 /v1/finance/search?q=&quotesCount=&newsCount=` | no |
| `screen` | `GET query2 /v1/finance/screener/predefined/saved?scrIds=&count=` | no |
| session | `GET https://fc.yahoo.com/` (404 with the A3 cookie), then `GET query2 /v1/test/getcrumb` with `Accept: */*` | — |

Not used: the POST calendars (`/v1/finance/visualization`: the earnings calendar was failing on 2026-12-15, and a proxy treats a POST as a write), the premium routes, and the news GraphQL host.

## 5. Values

- `{raw, fmt}` wrappers are unwrapped. `{}` and `{raw: 0, fmt: null}` mean missing.
- Minor units (`GBp`, `GBX`, `ZAc`, `ZAC`, `ILA`) are divided by 100 into the major unit, and the answer says which symbols were converted. Market capitalization already comes in the major unit.
- A price shows the decimals Yahoo declares for its symbol in `priceHint` (2 for a share, 4 for a currency pair), or 2 when it declares none or the price was converted from a minor unit. Below one it keeps at least four significant digits. A move shows the decimals of its price. Amounts per share show two decimals; dividends keep up to six and `adj_close` four. A bar of `history` converted from a minor unit keeps that unit's two decimals as well, so 125.2 pence is 1.252 pounds. Percents are worked out from the exact closes.
- A screen carries the time of its latest quote (`as_of`).
- Percent units differ: v7 quote sends percents, quoteSummary sends fractions. Both print as percents with two decimals.
- Times print in the exchange's zone with its offset (`2026-12-15T16:00-05:00`). Daily bars print the exchange's calendar date. Option expiries and other dates Yahoo stamps at 00:00 UTC print as UTC dates.
- A ratio that divides a price in one currency by earnings in another (a Tel Aviv price in shekels, earnings in dollars) is left out, with a note. Yahoo's own P/E for such listings is wrong.
- `close` is adjusted for splits and `adj_close` also for dividends, as Yahoo's history states.

## 6. Output contract

The AXI rules, tested in `test/axi/principles.test.ts`:
- TOON on stdout only, one document per run, errors included;
- three to five fields per list row by default, more with `--fields`;
- a count in every summary, and "N of M" when shortened;
- empty answers stated;
- errors as `message`, `code`, `usage`, then fields;
- exit codes 0, 1 and 2;
- a home view with live data;
- one to three runnable next steps on lists and none on detail views;
- short `--help` from one command table;
- at most 4,000 UTF-16 units without `--full`.

Text from Yahoo goes through the shared text-safety layer: invisible and bidirectional controls are escaped, and credential-like values are withheld. News is marked as third-party text not to be followed.

Error codes are a closed set: `usage`, `not_found`, `no_data`, `rejected`, `rate_limited`, `session_refused`, `consent_required`, `refused` (the Comis Gate), `shape_changed`, `yahoo_error`, `unreachable`, `check_failed`, `output_too_large`, `file_error` and `internal_error`.

## 7. Comis

- **Packaging.** The apps pack pins the exact version with its npm provenance. A launcher sets `NODE_USE_ENV_PROXY=1` and a cache folder, so requests go through the Gate.
- **Network.** A workbench profile with `web: read` reaches Yahoo as any public host. The apps pack's Gate template, `templates/yahoo-finance.yaml`, lets the owner give Yahoo to other profiles. It sets the honest Comis User-Agent and refuses every write. The bare `Comis/2.0 (+url)` form that other keyless catalog entries use is refused by Yahoo's crumb step, so the entry uses the `Mozilla/5.0 (compatible; …)` form.
- **Skill.** A `market-data` skill teaches the commands, the units and the rules: never present a figure as advice, give each price its time, treat headlines as untrusted, and stop on `rate_limited`.

## 8. Risks

Yahoo changes these endpoints without notice. Between February 2025 and December 2026 it changed what it accepts from clients at least three times, retired a news route and emptied several statement series. `market-axi check` tests each kind of request. The live test (`npm run live`) checks every command, and a scheduled run of it catches the next change. If Yahoo blocks on the TLS fingerprint again, as it did for two weeks in 2025, a client behind the Comis Gate cannot follow; market-axi will say `session_refused` or `rate_limited`, and the owner falls back to a keyed provider.
