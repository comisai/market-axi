// Shared pieces of the commands: the client, symbol and flag checks, and the
// list and record views every command prints.

import { homedir } from 'node:os';
import type { CommandInput } from '../cli/table.ts';
import { usage } from '../errors.ts';
import { Client } from '../http.ts';
import { bounded, cut, render } from '../output/toon.ts';

export type Row = Record<string, unknown>;

export function client(input: CommandInput): Client {
  return new Client(input.io.env, input.io.http, input.io.now);
}

/**
 * Yahoo symbols: letters, digits and . - ^ = & in up to 24 characters, such
 * as AAPL, TEVA.TA, ^GSPC, ILS=X, BTC-USD, GC=F or BRK-B. Upper-cased, since
 * Yahoo's symbols are.
 */
export function symbolArg(text: string | undefined): string {
  const s = (text ?? '').trim();
  if (!/^[A-Za-z0-9.^=&-]{1,24}$/.test(s))
    throw usage(
      'A symbol is up to 24 letters, digits or . - ^ = &, such as AAPL, TEVA.TA, ^GSPC, ILS=X or BTC-USD. Find one with `market-axi search <name>`.',
    );
  return s.toUpperCase();
}

export function intFlag(
  value: unknown,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (typeof value !== 'string' || !/^\d+$/.test(value) || n < min || n > max)
    throw usage(`--${name} takes a whole number from ${min} to ${max}.`);
  return n;
}

export function choiceFlag<T extends string>(
  value: unknown,
  name: string,
  choices: readonly T[],
  fallback: T,
): T {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !choices.includes(value as T))
    throw usage(`--${name} takes one of: ${choices.join(', ')}.`);
  return value as T;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "20 of 164 bars", or "3 bars" when every row is shown. */
export function countLine(
  shown: number,
  total: number,
  noun: string,
  nouns = `${noun}s`,
): string {
  if (total === shown) return plural(total, noun, nouns);
  return `${shown} of ${total} ${total === 1 ? noun : nouns}`;
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '';

/** A table row: exactly `columns`, empty values as null, so TOON keeps the tabular form. */
export function tableRow(
  row: Row,
  columns: readonly string[],
  fieldLimit: number,
): Row {
  const out: Row = {};
  for (const name of columns) {
    const v = row[name];
    out[name] = isEmpty(v)
      ? null
      : typeof v === 'string' && Number.isFinite(fieldLimit)
        ? cut(v, fieldLimit)
        : v;
  }
  return out;
}

/** Drop empty values and cut long strings, recursively, for a record view. */
export function compact(value: unknown, fieldLimit: number): unknown {
  if (typeof value === 'string')
    return Number.isFinite(fieldLimit) ? cut(value, fieldLimit) : value;
  if (Array.isArray(value)) return value.map((v) => compact(v, fieldLimit));
  if (value && typeof value === 'object') {
    const out: Row = {};
    for (const [k, v] of Object.entries(value)) {
      if (isEmpty(v)) continue;
      if (
        v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        Object.keys(v).length === 0
      )
        continue;
      if (Array.isArray(v) && v.length === 0) continue;
      out[k] = compact(v, fieldLimit);
    }
    return out;
  }
  return value;
}

/** Check --fields against the columns a list can show. */
export function columnsFlag(
  v: unknown,
  fallback: readonly string[],
  known: readonly string[],
): string[] {
  if (typeof v !== 'string') return [...fallback];
  const asked = v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const unknown = asked.filter((c) => !known.includes(c));
  if (!asked.length || unknown.length) {
    throw usage(`--fields takes names from: ${known.join(', ')}.`);
  }
  return [...new Set(asked)];
}

export interface ListView {
  key: string;
  summary: string;
  head?: Row;
  rows: Row[];
  columns: readonly string[];
  help: readonly string[];
  full: boolean;
  /** A narrower command, named when even --full is too large. */
  narrower: string;
  /** Drop rows from the start instead of the end (latest rows matter most). */
  keepLast?: boolean;
}

/** A list bounded to the default output size: long fields are cut, then rows are dropped and counted. */
export function listOutput(view: ListView): string {
  return bounded(
    {
      total: view.rows.length,
      narrower: view.narrower,
      build: (shown, fieldLimit) => {
        const dropped = view.rows.length - shown;
        const doc: Row = {
          summary: dropped
            ? `${view.summary}; ${dropped} ${view.keepLast ? 'earliest' : 'last'} left out to fit, use --limit or --full`
            : view.summary,
          ...(view.head ?? {}),
        };
        const rows = view.keepLast
          ? view.rows.slice(view.rows.length - shown)
          : view.rows.slice(0, shown);
        doc[view.key] = rows.map((r) => tableRow(r, view.columns, fieldLimit));
        return render(doc, view.help);
      },
    },
    view.full,
  );
}

/** A single record: empty values dropped, long text cut unless --full. */
export function recordOutput(
  doc: Row,
  full: boolean,
  narrower: string,
  help: readonly string[] = [],
): string {
  return bounded(
    {
      total: 1,
      narrower,
      build: (_shown, fieldLimit) =>
        render(compact(doc, fieldLimit) as Row, help),
    },
    full,
  );
}

export function binPath(argv1: string | undefined): string {
  const home = homedir();
  const path = argv1 ?? 'market-axi';
  return home && path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

/** The note every answer with prices carries. */
export const SOURCE =
  'Yahoo Finance, unofficial; not affiliated with Yahoo. Information, not advice.';
