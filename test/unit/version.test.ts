import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { USER_AGENT } from '../../src/http.ts';
import { VERSION } from '../../src/version.ts';

it('the version matches package.json, and the user agent carries it', () => {
  const pkg = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  );
  assert.equal(VERSION, pkg.version);
  assert.equal(
    USER_AGENT,
    `Mozilla/5.0 (compatible; market-axi/${VERSION}; +https://github.com/comisai/market-axi)`,
  );
});
