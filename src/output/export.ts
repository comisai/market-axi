// --out writes every row to a CSV or JSONL file with fixed columns. The file
// appears only once it is complete, and an existing file is replaced only
// with --force.

import { link, lstat, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import type { Values } from '../cli/table.ts';
import { AxiError, usage } from '../errors.ts';
import { visible } from './text.ts';
import { type Doc, render } from './toon.ts';

const FILE_LIMIT = 64 * 1024 * 1024;

export interface ExportOptions {
  path: string;
  format: 'csv' | 'jsonl';
  force: boolean;
}

export function exportOptions(values: Values): ExportOptions | undefined {
  if (typeof values.out !== 'string') {
    if (values.force) throw usage('--force requires --out.');
    return;
  }
  const path = resolve(values.out);
  const extension = extname(path);
  if (extension !== '.csv' && extension !== '.jsonl')
    throw usage('--out needs a path ending in .csv or .jsonl.');
  if (['limit', 'full', 'fields'].some((flag) => values[flag] !== undefined))
    throw usage(
      '--out writes every row and every column, so it cannot be combined with --limit, --full or --fields.',
    );
  return {
    path,
    format: extension === '.csv' ? 'csv' : 'jsonl',
    force: values.force === true,
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export async function exportFile(
  options: ExportOptions,
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
  head: Doc,
): Promise<string> {
  const { path, format, force } = options;
  const lines: string[] = format === 'csv' ? [`${columns.join(',')}\n`] : [];
  for (const row of rows) {
    const cells = columns.map((c) => visible(row[c] ?? null));
    lines.push(
      format === 'csv'
        ? `${cells.map(csvCell).join(',')}\n`
        : `${JSON.stringify(Object.fromEntries(columns.map((c, i) => [c, cells[i]])))}\n`,
    );
  }
  const text = lines.join('');
  const bytes = Buffer.byteLength(text);
  if (bytes > FILE_LIMIT)
    throw new AxiError(
      'output_too_large',
      'The export is larger than 64 MiB. Ask for a shorter range or a longer interval.',
      { bytes, limit: FILE_LIMIT },
    );
  let temp: string | undefined;
  try {
    const existing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing && !force)
      throw usage(
        'The export file already exists. Choose a new path or use --force.',
      );
    if (existing && !existing.isFile())
      throw usage('--force can only replace a regular file.');
    temp = await mkdtemp(join(dirname(path), '.market-axi-'));
    const file = join(temp, 'export');
    await writeFile(file, text, { mode: 0o644, flag: 'wx' });
    if (force) await rename(file, path);
    else
      await link(file, path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST')
          throw usage(
            'The export file already exists. Choose a new path or use --force.',
          );
        throw error;
      });
    return render({
      summary: `Wrote ${rows.length} rows`,
      path,
      format,
      rows: rows.length,
      columns,
      ...head,
    });
  } catch (error) {
    if (error instanceof AxiError) throw error;
    throw new AxiError(
      'file_error',
      'Could not write the export. Check that the folder exists, is writable and has space.',
    );
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
  }
}
