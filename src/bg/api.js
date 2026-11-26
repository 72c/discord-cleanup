// Transport layer for the Discord HTTP API.
//
// Everything that talks to discord.com goes through `request()` so that rate
// limits are respected in one place: Discord hands out per-bucket budgets in
// response headers, and blowing through them is the fastest way to get an
// account flagged.

const BASE = 'https://discord.com/api/v9';

export class ApiError extends Error {
  constructor(code, { status = 0, body = null } = {}) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(done, Math.max(0, ms));
    function done() {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
export const isAbort = (error) => error?.name === 'AbortError';

// ---- credentials -----------------------------------------------------------

let token = null;

export function setToken(value) {
  token = value || null;
}

export function hasToken() {
  return Boolean(token);
}

// ---- rate limiting ---------------------------------------------------------

/** Per-bucket budget: `{ remaining, resetAt }` keyed by route. */
const buckets = new Map();
/** Set when Discord hands out a global 429 — nothing may go out until then. */
let globalUntil = 0;
/** Wall clock of the last dispatched request, for the user's floor delay. */
let lastRequestAt = 0;

const tuning = { minGap: 350, jitter: 200, maxRetries: 5 };
let onEvent = () => {};

export function configure(patch) {
  Object.assign(tuning, patch);
}

/** Lets the job engine surface waits/retries in the activity log. */
export function setEventSink(sink) {
  onEvent = sink || (() => {});
}

/**
 * Discord scopes buckets by "major parameter" (the channel/guild/webhook id)
 * and otherwise by route shape, so ids elsewhere in the path are collapsed.
 */
function routeKey(method, path) {
  const clean = path.split('?')[0];
  const major = clean.match(/^\/(channels|guilds|webhooks)\/(\d+)/);
  return `${method} ${clean.replace(/\d{15,}/g, ':id')}${major ? ` @${major[2]}` : ''}`;
}

async function gate(key, signal) {
  for (;;) {
    const now = Date.now();
    const bucket = buckets.get(key);
    const waits = [
      globalUntil - now,
      bucket && bucket.remaining <= 0 ? bucket.resetAt - now : 0,
      lastRequestAt + tuning.minGap - now,
    ];
    const wait = Math.max(0, ...waits);
    if (wait <= 0) break;
    if (wait > 1500) onEvent({ level: 'wait', text: `Rate limit — waiting ${(wait / 1000).toFixed(1)}s` });
    await sleep(wait, signal);
  }
  lastRequestAt = Date.now() + Math.random() * tuning.jitter;
}

function absorbHeaders(key, res) {
  const remaining = res.headers.get('x-ratelimit-remaining');
  const resetAfter = res.headers.get('x-ratelimit-reset-after');
  if (remaining === null || resetAfter === null) return;
  buckets.set(key, {
    remaining: Number(remaining),
    resetAt: Date.now() + Number(resetAfter) * 1000 + 120,
  });
}

const safeJson = async (res) => res.json().catch(() => null);
const backoff = (attempt) => Math.min(30_000, 600 * 2 ** attempt) + Math.random() * 400;

// ---- core ------------------------------------------------------------------

/**
 * Performs one API call, transparently waiting out rate limits.
 * Resolves to `{ status, data }`; throws {@link ApiError} for real failures.
 */
export async function request(path, { method = 'GET', body, signal, retries = tuning.maxRetries } = {}) {
  if (!token) throw new ApiError('no_token');
  const key = routeKey(method, path);

  for (let attempt = 0; ; attempt++) {
    await gate(key, signal);

    let res;
    try {
      res = await fetch(BASE + path, {
        method,
        headers: {
          Authorization: token,
          Accept: 'application/json',
          'X-Discord-Locale': 'en-US',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      if (attempt >= retries) throw new ApiError('network_error');
      await sleep(backoff(attempt), signal);
      continue;
    }

    absorbHeaders(key, res);

    if (res.status === 429) {
      const data = await safeJson(res);
      const isGlobal = Boolean(data?.global) || res.headers.get('x-ratelimit-scope') === 'global';
      const retryAfter = Number(data?.retry_after ?? res.headers.get('retry-after') ?? 1);
      const waitMs = retryAfter * 1000 + 350;
      if (isGlobal) globalUntil = Date.now() + waitMs;
      onEvent({
        level: 'warn',
        text: `${isGlobal ? 'Global rate' : 'Rate'} limit hit — backing off ${retryAfter.toFixed(1)}s`,
      });
      // 429s are expected during bulk work, so they get a deeper retry budget
      // than genuine transport errors before the job gives up.
      if (attempt >= retries + 6) throw new ApiError('rate_limited', { status: 429, body: data });
      await sleep(waitMs, signal);
      continue;
    }

    if (res.status === 401) {
      setToken(null);
      throw new ApiError('unauthorized', { status: 401 });
    }

    if (res.status >= 500) {
      if (attempt >= retries) throw new ApiError(`server_error_${res.status}`, { status: res.status });
      await sleep(backoff(attempt), signal);
      continue;
    }

    if (!res.ok) {
      const data = await safeJson(res);
      throw new ApiError(data?.message || `http_${res.status}`, { status: res.status, body: data });
    }

    return { status: res.status, data: res.status === 204 ? null : await safeJson(res) };
  }
}

/** Convenience wrapper for the common case where only the body matters. */
export const api = async (path, options) => (await request(path, options)).data;
