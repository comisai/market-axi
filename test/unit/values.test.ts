import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fractionPct,
  isoDate,
  localDate,
  localTime,
  major,
  money,
  num,
  raw,
  utcDate,
} from '../../src/values.ts';

describe('values', () => {
  it('unwraps {raw, fmt} and treats emptied fields as missing', () => {
    assert.equal(raw({ raw: 2.84, fmt: '2.84' }), 2.84);
    assert.equal(raw({}), null);
    assert.equal(raw({ raw: 0, fmt: null, longFmt: '0' }), null);
    assert.equal(raw({ raw: 0, fmt: '0.00' }), 0);
    assert.equal(num('12'), null);
    assert.equal(num(Number.NaN), null);
  });

  it('shows minor-unit prices in the major unit', () => {
    assert.deepEqual(money('ILA'), {
      currency: 'ILS',
      divisor: 100,
      quoted: 'ILA',
    });
    assert.deepEqual(money('GBp'), {
      currency: 'GBP',
      divisor: 100,
      quoted: 'GBp',
    });
    assert.deepEqual(money('ZAc'), {
      currency: 'ZAR',
      divisor: 100,
      quoted: 'ZAc',
    });
    assert.deepEqual(money('GBP'), { currency: 'GBP', divisor: 1 });
    assert.equal(major(13330, money('ILA')), 133.3);
    assert.equal(major(120.25, money('GBp')), 1.2025);
    assert.equal(major(0.1 + 0.2, money('USD')), 0.3);
  });

  it('turns fractions into percents', () => {
    assert.equal(fractionPct(0.0634), 6.34);
    assert.equal(fractionPct(-0.014999912), -1.5);
    assert.equal(fractionPct(null), null);
  });

  it("shows times in the exchange's zone with its offset, across daylight saving", () => {
    assert.equal(
      localTime(1797368401, 'America/New_York'),
      '2026-12-15T16:00-05:00',
    );
    assert.equal(
      localTime(1781208000, 'America/New_York'),
      '2026-06-11T16:00-04:00',
    );
    assert.equal(
      localTime(1797348346, 'Asia/Jerusalem'),
      '2026-12-15T17:25+02:00',
    );
    assert.equal(
      localTime(1797371998, 'Europe/London'),
      '2026-12-15T21:59+00:00',
    );
    assert.equal(localTime(1797371998, 'Not/AZone'), '2026-12-15T21:59+00:00');
    assert.equal(localDate(1797368401, 'Asia/Tokyo'), '2026-12-16');
    assert.equal(utcDate(1797379200), '2026-12-16');
    assert.equal(localTime(0, 'UTC'), null);
  });

  it('checks dates are real', () => {
    assert.ok(isoDate('2026-02-28'));
    assert.ok(!isoDate('2026-02-30'));
    assert.ok(!isoDate('2026-2-3'));
  });
});
