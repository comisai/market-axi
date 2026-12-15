import assert from 'node:assert/strict';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  readState,
  SESSION_MAX_AGE_MS,
  stateDir,
  usable,
  writeState,
} from '../../src/session.ts';
import { tempDir } from '../helpers.ts';

describe('session file', () => {
  it('round-trips, is owner-only, and drops what it cannot trust', () => {
    const env = { XDG_CACHE_HOME: tempDir() };
    const now = Date.now();
    writeState(env, {
      session: {
        cookie: 'A3=x',
        crumb: 'abcdEF12345',
        expires: now + 1000,
        saved: now,
      },
      pause: { session: now + 5000 },
    });
    const state = readState(env);
    assert.equal(state.session?.crumb, 'abcdEF12345');
    assert.equal(state.pause.session, now + 5000);
    assert.equal(
      statSync(join(stateDir(env), 'session.json')).mode & 0o777,
      0o600,
    );
    assert.equal(statSync(stateDir(env)).mode & 0o777, 0o700);
    writeFileSync(
      join(stateDir(env), 'session.json'),
      JSON.stringify({
        version: 1,
        session: {
          cookie: 'A3=x',
          crumb: 'Too Many Requests',
          expires: 1,
          saved: 1,
        },
        pause: {},
      }),
    );
    assert.equal(readState(env).session, undefined);
  });

  it('a session is used until its cookie expires or it is a week old', () => {
    const now = Date.now();
    const s = {
      cookie: 'A3=x',
      crumb: 'abcdEF12345',
      expires: now + 1000,
      saved: now,
    };
    assert.ok(usable({ session: s, pause: {} }, now));
    assert.equal(usable({ session: s, pause: {} }, now + 2000), undefined);
    assert.equal(
      usable(
        { session: { ...s, expires: now + 2 * SESSION_MAX_AGE_MS }, pause: {} },
        now + SESSION_MAX_AGE_MS + 1,
      ),
      undefined,
    );
  });

  it('a read-only cache folder only costs a new session', () => {
    const base = tempDir();
    mkdirSync(join(base, 'market-axi'));
    writeFileSync(join(base, 'market-axi', 'session.json'), '');
    const env = { XDG_CACHE_HOME: join(base, 'market-axi', 'session.json') };
    assert.doesNotThrow(() => writeState(env, { pause: {} }));
    assert.deepEqual(readState(env), { pause: {} });
  });
});
