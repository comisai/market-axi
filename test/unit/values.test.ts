import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fractionPct,
  isoDate,
  localDate,
  localTime,
  major,
  money,
  move,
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
      digits: 2,
      quoted: 'ILA',
    });
    assert.deepEqual(money('GBp'), {
      currency: 'GBP',
      divisor: 100,
      digits: 2,
      quoted: 'GBp',
    });
    assert.deepEqual(money('ZAc'), {
      currency: 'ZAR',
      divisor: 100,
      digits: 2,
      quoted: 'ZAc',
    });
    assert.deepEqual(money('GBP'), { currency: 'GBP', divisor: 1, digits: 2 });
    assert.equal(major(13330, money('ILA')), 133.3);
    assert.equal(major(120.25, money('GBp')), 1.2);
    assert.equal(major(0.1 + 0.2, money('USD')), 0.3);
  });

  it('shows a price with the decimals Yahoo declares for it, or two', () => {
    assert.equal(major(290.8306, money('USD')), 290.83);
    assert.equal(major(290.8306, money('USD', 2)), 290.83);
    assert.equal(major(3.3860012, money('ILS', 4)), 3.386);
    assert.equal(major(1.2734312, money('USD', 4)), 1.2734);
    // The hint of a price in a minor unit counts the minor unit's decimals.
    assert.equal(major(747.6, money('ILA', 2)), 7.48);
    for (const odd of [-1, 2.5, 40, 'x', null])
      assert.equal(major(1.23456, money('USD', odd)), 1.23);
  });

  it('keeps four significant digits below one, so a small price is never 0', () => {
    assert.equal(major(0.75142, money('USD', 2)), 0.7514);
    assert.equal(major(0.04272, money('USD', 5)), 0.04272);
    assert.equal(major(0.00000303, money('USD', 5)), 0.00000303);
    assert.equal(major(0, money('USD')), 0);
  });

  it('shows a move with the decimals of its price', () => {
    assert.equal(move(0.7350006, money('USD', 2), 119.955), 0.74);
    assert.equal(move(-0.0029001236, money('ILS', 4), 3.386), -0.0029);
    assert.equal(
      move(-1.09999974e-7, money('USD', 5), 0.00000303),
      -0.00000011,
    );
    assert.equal(move(50, money('ILA', 2), 13330), 0.5);
    assert.equal(move(null, money('USD'), 10), null);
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
