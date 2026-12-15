# market-axi implementation plan

**Status:** done for 0.1.0. Each step names its test.

| Step | Module | What | Test |
| --- | --- | --- | --- |
| I1 | `src/cli/table.ts`, `parse.ts`, `run.ts` | One command table; strict flags (unknown flags named, values never echoed); help, version and exit codes | `test/axi/principles.test.ts` 6, 7, 10 |
| I2 | `src/output/text.ts`, `toon.ts` | Text safety; TOON with a help footer; size bounds and `--full` | principles 1, 1b, 3; bidi test |
| I3 | `src/http.ts` | Honest User-Agent, pacing, deadline, Gate refusals, Yahoo's error objects | contract: user agent, refusals |
| I4 | `src/session.ts` | Owner-only session file; lazy cookie and crumb; one renewal; pauses after 429 | contract: reuse, stale crumb, 429 pause; `test/unit/session.test.ts` |
| I5 | `src/values.ts` | `{raw, fmt}`, minor units, percents, exchange-local times, dates | `test/unit/values.test.ts` |
| I6 | `src/commands/quotes.ts` | home, `quote`, `markets`, `trending`; mixed-currency ratios left out | contract: units, P/E |
| I7 | `src/commands/history.ts`, `src/output/export.ts` | `history` (range, dates, intraday, events, `--out`) and `dividends` | contract: dates, Tel Aviv, export, refused range |
| I8 | `src/commands/company.ts` | `profile`, `stats`, `earnings`, `analysts`, `holders`, `insiders` | principles 2, 3, 9 |
| I9 | `src/commands/financials.ts` | Three statements by year or quarter; total revenue fallback; missing items named | contract: financials |
| I10 | `src/commands/options.ts` | Nearest strikes, expiries, sides | contract: options |
| I11 | `src/commands/discover.ts` | `search`, `news` (marked untrusted), `screen` (20 checked screens) | contract: news, screen |
| I12 | `src/commands/check.ts` | Live self-test; exits 1 with every step listed | contract: check, refused crumb |
| I13 | `test/fake/yahoo-fake.ts`, `test/fixtures/` | Fake Yahoo with the real rules; fixtures trimmed from real answers, names replaced | all contract and AXI tests |
| I14 | `test/live/market-live.mjs` | 36 live cases, one request at a time | `npm run live` |
| I15 | `scripts/check-package.mjs`, workflows | Package contents, bin, exact TOON pin; CI on Node 22 and 24; release with provenance | CI |
