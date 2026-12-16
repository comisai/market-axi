// HTTP to Yahoo Finance's public web endpoints, directly or through a proxy
// (HTTPS_PROXY with NODE_USE_ENV_PROXY=1, as the Comis Gate uses).
//
// The rules that keep market-axi a polite client:
// - it names itself honestly in its User-Agent and never imitates a browser;
// - it sends one request at a time, at least a quarter of a second apart;
// - it asks for a cookie and crumb only for the endpoints that need them, and
//   keeps them for later commands;
// - on a 429 it stops, remembers for how long, and says so: it never retries
//   with another identity, another session or another address.

import { AxiError } from './errors.ts';
import {
  CRUMB,
  type Kind,
  readState,
  type Saved,
  type State,
  usable,
  writeState,
} from './session.ts';
import { VERSION } from './version.ts';

export const USER_AGENT = `Mozilla/5.0 (compatible; market-axi/${VERSION}; +https://github.com/comisai/market-axi)`;

export const REQUEST_TIMEOUT_MS = 20_000;
/** A command's whole budget when the caller sets no COMIS_DEADLINE. */
export const COMMAND_BUDGET_MS = 25_000;
export const GAP_MS = 250;
/** How long to wait after a 429, by kind of request. */
export const PAUSE_MS: Readonly<Record<Kind, number>> = {
  session: 75_000,
  open: 15_000,
};

export interface HttpDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
}

export const defaultDeps: HttpDeps = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface Origins {
  /** Sets the session cookie. */
  cookie: string;
  query1: string;
  query2: string;
}

export const YAHOO: Origins = {
  cookie: 'https://fc.yahoo.com/',
  query1: 'https://query1.finance.yahoo.com',
  query2: 'https://query2.finance.yahoo.com',
};

/** MARKET_AXI_ORIGIN sends every request to one origin: for tests only. */
export function origins(env: NodeJS.ProcessEnv): Origins {
  const o = env.MARKET_AXI_ORIGIN;
  if (!o) return YAHOO;
  const url = new URL(o);
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new AxiError('usage', 'MARKET_AXI_ORIGIN must be an http(s) URL.');
  const base = url.origin;
  return { cookie: `${base}/`, query1: base, query2: base };
}

export type Query = Record<string, string | number | undefined>;

export interface Request {
  host: 'query1' | 'query2';
  path: string;
  query?: Query;
  /** The endpoint needs the cookie and crumb. */
  session?: boolean;
  /** What was asked, for messages: "AAPL", "the AAPL options". */
  what: string;
  method?: 'GET' | 'POST';
  body?: unknown;
}

export interface Answer {
  status: number;
  headers: Headers;
  text: string;
  json: unknown;
  ms: number;
}

/** Yahoo's error object, wherever the endpoint puts it. */
export function yahooError(
  json: unknown,
): { code?: string; description?: string } | undefined {
  if (!json || typeof json !== 'object') return undefined;
  for (const key of Object.keys(json as object)) {
    const inner = (json as Record<string, unknown>)[key];
    const error =
      inner && typeof inner === 'object'
        ? (inner as Record<string, unknown>).error
        : undefined;
    if (error && typeof error === 'object') {
      const e = error as Record<string, unknown>;
      return {
        ...(typeof e.code === 'string' ? { code: e.code } : {}),
        ...(typeof e.description === 'string'
          ? { description: e.description }
          : {}),
      };
    }
  }
  return undefined;
}

/** Yahoo's 401 answers that mean the cookie or crumb is no longer good. */
export function staleSession(answer: Answer): boolean {
  if (answer.status !== 401) return false;
  return /Invalid (Crumb|Cookie)|unable to access this feature/i.test(
    answer.text,
  );
}

function cookiesOf(headers: Headers): { cookie: string; expires: number } {
  const lines = headers.getSetCookie?.() ?? [];
  const pairs: string[] = [];
  let expires = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const [pair, ...attributes] = line.split(';');
    if (!pair || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+=/.test(pair.trim())) continue;
    pairs.push(pair.trim());
    for (const a of attributes) {
      const [k, v] = a.trim().split('=');
      if (k?.toLowerCase() === 'max-age' && v && /^\d+$/.test(v))
        expires = Math.min(expires, Date.now() + Number(v) * 1000);
      else if (k?.toLowerCase() === 'expires' && v) {
        const t = Date.parse(a.trim().slice(8));
        if (Number.isFinite(t)) expires = Math.min(expires, t);
      }
    }
  }
  return {
    cookie: pairs.join('; '),
    expires: Number.isFinite(expires) ? expires : Date.now() + 86_400_000,
  };
}

export class Client {
  private readonly deps: HttpDeps;
  private readonly env: NodeJS.ProcessEnv;
  private readonly now: () => Date;
  private readonly origins: Origins;
  private readonly deadline: number;
  private state: State;
  private session: Saved | undefined;
  private last = Number.NEGATIVE_INFINITY;
  /** Requests sent by this command, for `check`. */
  sent = 0;

  constructor(env: NodeJS.ProcessEnv, deps: HttpDeps, now: () => Date) {
    this.env = env;
    this.deps = deps;
    this.now = now;
    this.origins = origins(env);
    const given = Number(env.COMIS_DEADLINE);
    this.deadline =
      Number.isSafeInteger(given) && given > 0
        ? given
        : now().getTime() + COMMAND_BUDGET_MS;
    this.state = readState(env);
    this.session = usable(this.state, now().getTime());
  }

  private left(): number {
    return this.deadline - this.now().getTime() - 500;
  }

  private checkPause(kind: Kind): void {
    const until = this.state.pause[kind];
    const now = this.now().getTime();
    if (until && until > now) {
      const seconds = Math.ceil((until - now) / 1000);
      const which =
        kind === 'session'
          ? 'command that needs a Yahoo session (quote, stats and the like)'
          : 'command';
      throw new AxiError(
        'rate_limited',
        `Yahoo asked market-axi to slow down. Wait ${seconds} s before the next ${which}; do not retry sooner, and do not start a new session to get around it.`,
        { wait_seconds: seconds },
      );
    }
  }

  private pause(kind: Kind): number {
    const until = this.now().getTime() + PAUSE_MS[kind];
    this.state.pause[kind] = until;
    writeState(this.env, this.state);
    return Math.ceil(PAUSE_MS[kind] / 1000);
  }

  private async send(
    url: URL,
    init: { method: string; headers: Record<string, string>; body?: string },
  ): Promise<Answer> {
    const wait = this.last + GAP_MS - performance.now();
    if (wait > 0) await this.deps.sleep(wait);
    this.last = performance.now();
    const timeout = Math.min(REQUEST_TIMEOUT_MS, this.left());
    if (timeout <= 0)
      throw new AxiError(
        'unreachable',
        'The time for this command ran out before Yahoo answered.',
      );
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let response: Response | undefined;
    let text: string;
    this.sent++;
    try {
      response = await this.deps.fetch(url, {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
      });
      text = await response.text();
    } catch {
      throw new AxiError(
        'unreachable',
        controller.signal.aborted
          ? `Yahoo did not answer within ${Math.round(timeout / 1000)} s.`
          : 'Yahoo could not be reached. Check the network, or whether the proxy (the Comis Gate) is running.',
      );
    } finally {
      clearTimeout(timer);
      controller.abort();
      if (response?.body) await response.body.cancel().catch(() => {});
    }
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    return {
      status: response.status,
      headers: response.headers,
      text,
      json,
      ms: Math.round(performance.now() - started),
    };
  }

  private gateRefusal(answer: Answer): AxiError | undefined {
    const refusal = answer.headers.get('comis-refusal');
    if (!refusal) return undefined;
    const known: Record<string, string> = {
      destination_refused:
        "The Gate does not let this workbench reach Yahoo Finance. Ask the owner to add the apps pack's Yahoo Finance template, templates/yahoo-finance.yaml, to the Gate's gate.yaml and list it in this workbench's profile.",
      service_not_connected:
        "The Gate has no Yahoo Finance service for this workbench. Ask the owner to add the apps pack's Yahoo Finance template, templates/yahoo-finance.yaml, to the Gate.",
    };
    return new AxiError(
      'refused',
      known[refusal] ??
        `The Gate refused this request (${refusal}). Do not retry; tell the owner.`,
      { refusal },
    );
  }

  /** Get the cookie and a crumb for it, and save both. */
  private async newSession(): Promise<Saved> {
    this.checkPause('session');
    const headers = { 'User-Agent': USER_AGENT, Accept: '*/*' };
    const first = await this.send(new URL(this.origins.cookie), {
      method: 'GET',
      headers,
    });
    const refused = this.gateRefusal(first);
    if (refused) throw refused;
    const location = first.headers.get('location') ?? '';
    if (
      first.status >= 300 &&
      first.status < 400 &&
      /consent|guce/i.test(location)
    ) {
      throw new AxiError(
        'consent_required',
        'Yahoo sent the session request to its consent page, as it does for some regions. market-axi does not fill in that page. history, search, news, screen and markets need no session and still work.',
      );
    }
    const { cookie, expires } = cookiesOf(first.headers);
    if (!cookie)
      throw new AxiError(
        'session_refused',
        `Yahoo set no session cookie (status ${first.status}). history, search, news, screen and markets need no session and still work; run \`market-axi check\` to see which steps pass.`,
        { status: first.status },
      );
    const crumbAnswer = await this.send(
      new URL('/v1/test/getcrumb', this.origins.query2),
      { method: 'GET', headers: { ...headers, Cookie: cookie } },
    );
    const refusedCrumb = this.gateRefusal(crumbAnswer);
    if (refusedCrumb) throw refusedCrumb;
    const crumb = crumbAnswer.text.trim();
    if (crumbAnswer.status === 429) {
      const wait = this.pause('session');
      throw new AxiError(
        'session_refused',
        `Yahoo refused the session step (429). Wait ${wait} s. If it keeps refusing while history and search still work, Yahoo changed what it accepts from clients like this one: run \`market-axi check\` and tell the owner. Do not retry in a loop.`,
        { status: 429, wait_seconds: wait },
      );
    }
    if (crumbAnswer.status !== 200 || !CRUMB.test(crumb)) {
      throw new AxiError(
        'session_refused',
        `Yahoo did not issue a session crumb (status ${crumbAnswer.status}). history, search, news, screen and markets need no session and still work; run \`market-axi check\` to see which steps pass.`,
        { status: crumbAnswer.status },
      );
    }
    const now = this.now().getTime();
    const s: Saved = { cookie, crumb, expires, saved: now };
    this.state.session = s;
    writeState(this.env, this.state);
    return s;
  }

  private url(request: Request, crumb?: string): URL {
    const url = new URL(request.path, this.origins[request.host]);
    for (const [k, v] of Object.entries(request.query ?? {}))
      if (v !== undefined) url.searchParams.set(k, String(v));
    if (crumb) url.searchParams.set('crumb', crumb);
    return url;
  }

  private once(request: Request, session?: Saved): Promise<Answer> {
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      Accept: '*/*',
    };
    if (session) headers.Cookie = session.cookie;
    if (request.body !== undefined)
      headers['Content-Type'] = 'application/json';
    return this.send(this.url(request, session?.crumb), {
      method: request.method ?? 'GET',
      headers,
      ...(request.body !== undefined
        ? { body: JSON.stringify(request.body) }
        : {}),
    });
  }

  /** One read: its JSON, or a classified error. */
  async get(request: Request): Promise<unknown> {
    const kind: Kind = request.session ? 'session' : 'open';
    this.checkPause(kind);
    let session: Saved | undefined;
    if (request.session) session = this.session ?? (await this.newSession());
    let answer = await this.once(request, session);
    if (request.session && staleSession(answer)) {
      // The saved cookie or crumb went stale: one new session, one more try.
      this.session = undefined;
      session = await this.newSession();
      this.session = session;
      answer = await this.once(request, session);
    } else if (session) this.session = session;
    if ([502, 503, 504].includes(answer.status) && this.left() > 6_000) {
      await this.deps.sleep(1_000);
      answer = await this.once(request, session);
    }
    return this.result(answer, request, kind);
  }

  private result(answer: Answer, request: Request, kind: Kind): unknown {
    const refused = this.gateRefusal(answer);
    if (refused) throw refused;
    const { status } = answer;
    const said = yahooError(answer.json);
    const words = said?.description ?? said?.code;
    if (status === 200) {
      if (answer.json === undefined)
        throw new AxiError(
          'shape_changed',
          `Yahoo answered ${request.what} with something other than JSON. Its interface may have changed; run \`market-axi check\`.`,
        );
      if (said && (said.code || said.description))
        throw new AxiError(
          'not_found',
          `Yahoo found nothing for ${request.what}: ${words}.`,
        );
      return answer.json;
    }
    if (status === 429) {
      const wait = this.pause(kind);
      throw new AxiError(
        'rate_limited',
        `Yahoo is limiting requests (429). Wait ${wait} s before the next command of this kind; do not retry sooner, and do not start a new session to get around it.`,
        { wait_seconds: wait },
      );
    }
    if (status === 404)
      throw new AxiError(
        'not_found',
        words
          ? `Yahoo found nothing for ${request.what}: ${words}.`
          : `Yahoo found nothing for ${request.what}. Check the symbol with \`market-axi search <name>\`.`,
      );
    if (status === 401)
      throw new AxiError(
        'session_refused',
        `Yahoo refused the session for ${request.what} even after a fresh one. Run \`market-axi check\` and tell the owner if it fails.`,
        { status },
      );
    if (status >= 300 && status < 400)
      throw new AxiError(
        'yahoo_error',
        `Yahoo answered ${request.what} with a redirect (${status}), which market-axi does not follow.`,
        { status },
      );
    if (status >= 400 && status < 500)
      throw new AxiError(
        'rejected',
        words
          ? `Yahoo refused the request for ${request.what}: ${words}`
          : `Yahoo refused the request for ${request.what} (${status}).`,
        { status },
      );
    throw new AxiError(
      'yahoo_error',
      words
        ? `Yahoo failed on ${request.what} (${status}): ${words}`
        : `Yahoo failed on ${request.what} (${status}). Try once more in a minute.`,
      { status },
    );
  }
}
