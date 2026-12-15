import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itemName } from '../../src/commands/financials.ts';
import { origins, staleSession, YAHOO, yahooError } from '../../src/http.ts';

const answer = (status: number, text: string) => ({
  status,
  text,
  headers: new Headers(),
  json: undefined,
  ms: 0,
});

describe('http', () => {
  it("finds Yahoo's error object under any key", () => {
    assert.deepEqual(
      yahooError({
        chart: {
          result: null,
          error: { code: 'Not Found', description: 'No data found' },
        },
      }),
      { code: 'Not Found', description: 'No data found' },
    );
    assert.deepEqual(
      yahooError({
        quoteSummary: { result: null, error: { code: 'Unauthorized' } },
      }),
      {
        code: 'Unauthorized',
      },
    );
    assert.equal(
      yahooError({ quoteResponse: { result: [], error: null } }),
      undefined,
    );
  });

  it('knows which 401 answers mean a stale session', () => {
    assert.ok(
      staleSession(
        answer(401, '{"finance":{"error":{"description":"Invalid Crumb"}}}'),
      ),
    );
    assert.ok(
      staleSession(answer(401, 'User is unable to access this feature')),
    );
    assert.ok(!staleSession(answer(401, 'something else')));
    assert.ok(!staleSession(answer(429, 'Invalid Crumb')));
  });

  it('talks to Yahoo unless a test origin is set', () => {
    assert.deepEqual(origins({}), YAHOO);
    assert.equal(
      origins({ MARKET_AXI_ORIGIN: 'http://127.0.0.1:9' }).query1,
      'http://127.0.0.1:9',
    );
    assert.throws(() => origins({ MARKET_AXI_ORIGIN: 'file:///etc' }));
  });

  it('names statement items in plain words', () => {
    assert.equal(
      itemName('CashAndCashEquivalents'),
      'Cash and cash equivalents',
    );
    assert.equal(itemName('EBITDA'), 'EBITDA');
    assert.equal(itemName('DilutedEPS'), 'Diluted EPS');
    assert.equal(itemName('NetPPE'), 'Net PPE');
  });
});
