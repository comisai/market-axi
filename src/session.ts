// The saved Yahoo session: the cookie from fc.yahoo.com and the crumb Yahoo
// issued for it, plus the times until which Yahoo asked market-axi to pause.
// It lives in the cache folder, owner-only. Losing it only costs one more
// session request, so every failure to read or write it is ignored.

import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The two request kinds Yahoo limits apart: with a session, and without. */
export type Kind = 'session' | 'open';

export interface Saved {
  cookie: string;
  crumb: string;
  /** When the cookie expires, epoch ms. */
  expires: number;
  /** When it was saved, epoch ms. */
  saved: number;
}

export interface State {
  session?: Saved;
  /** Epoch ms until which requests of each kind wait, after a 429. */
  pause: Partial<Record<Kind, number>>;
}

const VERSION = 1;
/** A session is renewed after this long even if Yahoo still accepts it. */
export const SESSION_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export function stateDir(env: NodeJS.ProcessEnv): string {
  const base = env.XDG_CACHE_HOME || join(env.HOME || homedir(), '.cache');
  return join(base, 'market-axi');
}

const file = (env: NodeJS.ProcessEnv) => join(stateDir(env), 'session.json');

const COOKIE = /^[\x21-\x7e]([\x20-\x7e]{0,4094}[\x21-\x7e])?$/;
export const CRUMB = /^[A-Za-z0-9./_-]{6,64}$/;

function saved(value: unknown): Saved | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const s = value as Record<string, unknown>;
  if (
    typeof s.cookie === 'string' &&
    COOKIE.test(s.cookie) &&
    typeof s.crumb === 'string' &&
    CRUMB.test(s.crumb) &&
    typeof s.expires === 'number' &&
    typeof s.saved === 'number'
  )
    return {
      cookie: s.cookie,
      crumb: s.crumb,
      expires: s.expires,
      saved: s.saved,
    };
  return undefined;
}

export function readState(env: NodeJS.ProcessEnv): State {
  try {
    const parsed = JSON.parse(readFileSync(file(env), 'utf8')) as Record<
      string,
      unknown
    >;
    if (parsed.version !== VERSION) return { pause: {} };
    const pause: State['pause'] = {};
    const p = (parsed.pause ?? {}) as Record<string, unknown>;
    for (const kind of ['session', 'open'] as const) {
      if (typeof p[kind] === 'number') pause[kind] = p[kind];
    }
    const session = saved(parsed.session);
    return session ? { session, pause } : { pause };
  } catch {
    return { pause: {} };
  }
}

export function writeState(env: NodeJS.ProcessEnv, state: State): void {
  try {
    const dir = stateDir(env);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const path = file(env);
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ version: VERSION, ...state }), {
      mode: 0o600,
    });
    renameSync(temp, path);
  } catch {
    /* a read-only home only costs a new session next time */
  }
}

/** A saved session still worth using at `now`. */
export function usable(state: State, now: number): Saved | undefined {
  const s = state.session;
  if (!s) return undefined;
  if (s.expires <= now || now - s.saved > SESSION_MAX_AGE_MS) return undefined;
  return s;
}
