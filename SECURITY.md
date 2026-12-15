# Security Policy

market-axi reads public market data and holds no credentials. It keeps one file: a Yahoo session cookie and crumb in `$XDG_CACHE_HOME/market-axi/session.json`, readable only by its owner.

## Supported versions

Security fixes go to `main` and to the next `0.x` release on npm. Only the latest release is supported.

## Reporting a vulnerability

Do not open a public issue. Report it privately through GitHub:
1. Go to the [Security tab](https://github.com/comisai/market-axi/security/advisories/new).
2. Choose **Report a vulnerability**.

Include what the problem is and what an attacker could do with it, the version affected, and the steps to reproduce it, ideally against the fake Yahoo in `test/fake/`.

## Scope

**In scope:**
- A request to a host other than `fc.yahoo.com`, `query1.finance.yahoo.com` and `query2.finance.yahoo.com` (or the test origin), or any request that is not a read.
- The session file readable by other users, or the cookie or crumb appearing in output or errors.
- Text from Yahoo (names, summaries, headlines) passing invisible or bidirectional control characters through unescaped, or a credential-like value printed.
- A way to make market-axi retry after Yahoo refuses, change its User-Agent, or follow a redirect.
- Writing outside the `--out` path, or replacing a file without `--force`.

**Out of scope:** the accuracy of Yahoo's data, Yahoo's own availability, and Yahoo changing its endpoints.
