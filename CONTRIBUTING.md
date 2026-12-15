# Contributing

Thanks for helping. market-axi is small on purpose: one runtime dependency, one request at a time, and output an agent can read in one glance.

## Before you start

- Open an issue for anything larger than a fix, so we can agree on the command and its output first.
- Read [docs/market-axi-design.md](docs/market-axi-design.md). The rules in its "Politeness" section are not negotiable: no browser imitation, no rotation of addresses, identities or sessions, no retry after a refusal, no sign-in to Yahoo.

## Working on it

```sh
npm ci --ignore-scripts
npm run check
```

- Every change comes with a test. Behaviour tests run the real binary against the fake Yahoo in `test/fake/`.
- Fixtures are trimmed real answers with every person's name and headline replaced. Never add a real person's name, a cookie or a crumb.
- Output follows the AXI rules in `test/axi/principles.test.ts`: TOON on stdout, three to five fields per list row by default, a count in every summary, one to three next steps on lists, at most 4,000 characters without `--full`.
- If a change depends on Yahoo's live behaviour, run `npm run build && npm run live` and paste its summary in the pull request.
- Use plain English in messages and help: short sentences, one idea each.

## Pull requests

Use the template. Keep one concern per pull request. A maintainer reviews every change.
