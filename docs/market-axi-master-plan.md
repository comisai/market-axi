# market-axi master plan

| Stage | What | Status |
| --- | --- | --- |
| M0 | Review and live accessibility test: Yahoo reachable from a home IP and a datacenter IP, directly and through mitmproxy 12.3.0 (the Gate's TLS stack); the User-Agent rule; the rate limit | done 2026-12-15 ([Comis review](https://github.com/comisai/comis/pull/5967)) |
| M1 | Repository, design, plans, CI, release workflow | done |
| M2 | The CLI: 18 commands, fake Yahoo, unit, contract and AXI tests | done |
| M3 | Live suite against Yahoo: home IP, datacenter IP, through mitmproxy | done for 0.1.0 |
| M4 | Release 0.1.0 to npm with provenance (needs `NPM_TOKEN` in the `npm` environment) | done: 0.1.0 on 2026-12-16; 0.1.1 names the pack's Gate template |
| M5 | Comis: apps pack pin, launcher, doctor, `market-data` skill, the pack's Gate template `templates/yahoo-finance.yaml`, decision record, pack tests | |
| M6 | Comis live test: an owner asks the chief of staff market questions through the real stack and Gate | |
| M7 | A scheduled live check that catches Yahoo's next change | later |

Next versions, if asked: watchlists kept by the owner, the calendars once a Gate POST read rule exists, the EU consent step, and fund holdings.
