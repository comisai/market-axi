# Recipes

Prices now, in one request:

```sh
market-axi quote AAPL MSFT TEVA.TA ^TA125.TA ILS=X BTC-USD
```

A year of daily closes for a workbook:

```sh
market-axi history TEVA.TA --range 1y --out teva.csv
```

How a stock did between two dates, in the exchange's calendar:

```sh
market-axi history AAPL --from 2026-01-02 --to 2026-06-30 --interval 1wk
```

Is it expensive, and what do analysts expect?

```sh
market-axi stats AAPL
market-axi analysts AAPL
market-axi earnings AAPL
```

Five years of revenue and profit, then the balance sheet by quarter:

```sh
market-axi financials MSFT
market-axi financials MSFT --statement balance --quarterly
```

Dividend record and yield:

```sh
market-axi dividends KO --range max
```

Who moves today, and why:

```sh
market-axi screen day_gainers --limit 10
market-axi news NVDA
```

Options near the money for the next expiry, then a later one:

```sh
market-axi options SPY
market-axi options SPY --expiry 2027-01-15 --side puts --near 10
```

Find a symbol:

```sh
market-axi search "bank leumi"
```

Is Yahoo still answering as expected?

```sh
market-axi check
```
