// Values as Yahoo sends them, made plain: {raw, fmt} wrappers unwrapped,
// minor currency units converted to major ones, epoch seconds shown in the
// exchange's own time zone, and percents in one unit.

/** Yahoo wraps many numbers as {raw, fmt, longFmt}. An emptied field arrives as {} or {raw: 0, fmt: null}. */
export function raw(value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    if (Object.keys(o).length === 0) return null;
    if ('raw' in o) {
      if (o.fmt === null && o.raw === 0) return null;
      return o.raw;
    }
  }
  return value;
}

export function num(value: unknown): number | null {
  const v = raw(value);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function str(value: unknown): string | undefined {
  const v = raw(value);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

export function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Round to a number of decimals, keeping null. */
export function round(value: number | null, digits = 2): number | null {
  if (value === null) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** A price-like number with at most `digits` decimals, without float noise. */
function price(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}

/** A percent already in percent units (v7 quote), to two decimals. */
export function pct(value: unknown): number | null {
  return round(num(value), 2);
}

/** A fraction (quoteSummary, 0.0123) as a percent to two decimals (1.23). */
export function fractionPct(value: unknown): number | null {
  const v = num(value);
  return v === null ? null : round(v * 100, 2);
}

/**
 * Currencies Yahoo quotes in a minor unit: London in pence, Johannesburg in
 * cents, Tel Aviv in agorot. Prices are shown in the major unit.
 */
export const MINOR_UNITS: Readonly<Record<string, string>> = {
  GBp: 'GBP',
  GBX: 'GBP',
  ZAc: 'ZAR',
  ZAC: 'ZAR',
  ILA: 'ILS',
};

export interface Money {
  /** The major currency, such as ILS for a price Yahoo sends in ILA. */
  currency: string | null;
  /** Divide a price by this to reach the major unit: 100 or 1. */
  divisor: number;
  /** Decimals a price of one or more shows in the major unit. */
  digits: number;
  /** Yahoo's own code, when it differs from `currency`. */
  quoted?: string;
}

/**
 * The currency of a price and the decimals it shows: those Yahoo declares for
 * the symbol in `priceHint` (2 for a share, 4 for a currency pair), or 2. The
 * hint of a price in a minor unit counts that unit's decimals, so it is not
 * used for the major one.
 */
export function money(currency: unknown, hint?: unknown): Money {
  const code = str(currency);
  const declared = num(hint);
  const digits =
    declared !== null &&
    Number.isInteger(declared) &&
    declared >= 0 &&
    declared <= 8
      ? declared
      : 2;
  if (!code) return { currency: null, divisor: 1, digits };
  const major = MINOR_UNITS[code];
  return major
    ? { currency: major, divisor: 100, digits: 2, quoted: code }
    : { currency: code, divisor: 1, digits };
}

/** Decimals for a price: its usual ones, and below one at least four significant digits, so a small price never shows as 0. */
function decimals(value: number, m: Money): number {
  const size = Math.abs(value);
  if (size === 0 || size >= 1) return m.digits;
  return Math.min(20, Math.max(m.digits, 3 - Math.floor(Math.log10(size))));
}

/** A price in the major unit, with its usual decimals unless `digits` is given. */
export function major(
  value: unknown,
  m: Money,
  digits?: number,
): number | null {
  const v = num(value);
  if (v === null) return null;
  const inMajor = v / m.divisor;
  return price(inMajor, digits ?? decimals(inMajor, m));
}

/** A bar's price: one converted from a minor unit keeps that unit's two decimals, so a move of under a penny stays in the series. */
export function barPrice(value: unknown, m: Money): number | null {
  const v = num(value);
  if (v === null) return null;
  const inMajor = v / m.divisor;
  return price(inMajor, Math.max(decimals(inMajor, m), m.quoted ? 4 : 0));
}

/** An amount per share, such as earnings, in its own major currency: two decimals, or four significant digits below one. */
export function perShare(value: unknown): number | null {
  return major(value, { currency: null, divisor: 1, digits: 2 });
}

/** A price's move in the major unit, with the decimals of the price itself. */
export function move(value: unknown, m: Money, of: unknown): number | null {
  const at = num(of);
  return major(value, m, at === null ? m.digits : decimals(at / m.divisor, m));
}

const PARTS = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = PARTS.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    });
    PARTS.set(timeZone, f);
  }
  return f;
}

function zoneOrUtc(timeZone: unknown): string {
  const zone = str(timeZone);
  if (!zone) return 'UTC';
  try {
    formatter(zone);
    return zone;
  } catch {
    return 'UTC';
  }
}

interface Local {
  date: string;
  minute: string;
  offset: string;
}

function local(epochSeconds: number, timeZone: unknown): Local {
  const parts: Record<string, string> = {};
  for (const p of formatter(zoneOrUtc(timeZone)).formatToParts(
    new Date(epochSeconds * 1000),
  ))
    parts[p.type] = p.value;
  const offset = (parts.timeZoneName ?? 'GMT').replace('GMT', '') || '+00:00';
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: `${parts.hour}:${parts.minute}`,
    offset,
  };
}

/** Epoch seconds as the exchange's local time with its offset: 2026-12-15T16:00-05:00. */
export function localTime(epoch: unknown, timeZone: unknown): string | null {
  const v = num(epoch);
  if (v === null || v <= 0) return null;
  const l = local(v, timeZone);
  return `${l.date}T${l.minute}${l.offset}`;
}

/** Epoch seconds as the exchange's local calendar date. */
export function localDate(epoch: unknown, timeZone: unknown): string | null {
  const v = num(epoch);
  if (v === null || v <= 0) return null;
  return local(v, timeZone).date;
}

/** Epoch seconds as a UTC calendar date, for dates Yahoo stamps at 00:00 UTC. */
export function utcDate(epoch: unknown): string | null {
  const v = num(epoch);
  if (v === null || v <= 0) return null;
  return new Date(v * 1000).toISOString().slice(0, 10);
}

/** A YYYY-MM-DD flag value, checked to be a real date. */
export function isoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(text);
}
