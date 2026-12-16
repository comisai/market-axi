# Changelog

## 0.1.3

The bars of `history` keep a minor unit's own decimals: a London close of 125.2 pence is 1.252 pounds, not 1.25, so a chart shows a move of under a penny. `quote` and the other commands still show two.

## 0.1.2

- Prices show the decimals Yahoo declares for the symbol: two for a share, four for a currency pair. Below one they keep four significant digits, so a very small price no longer shows as 0. Amounts per share show two decimals.
- `history` works its percents out from the exact closes, not the shown ones.
- `screen` says when its figures are from (`as_of`), and the market's state when every row shares it. `--fields` takes `time`.

## 0.1.1

The Gate refusal hint names the apps pack's Yahoo Finance template, `templates/yahoo-finance.yaml`, where Comis ships it, instead of a catalog file. The live suite's home case accepts the S&P 500 future, which Yahoo lists outside US trading hours.

## 0.1.0

First release: home view, `quote`, `history`, `dividends`, `profile`, `stats`, `financials`, `earnings`, `analysts`, `holders`, `insiders`, `options`, `search`, `news`, `screen`, `trending`, `markets` and `check`. Honest User-Agent, one request at a time, saved session, stop on 429, minor currency units shown in the major unit, and mixed-currency ratios left out.
