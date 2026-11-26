// The job engine.
//
// Every destructive action runs as a single, cancellable, pausable job so the
// UI has one consistent thing to render and the service worker has one thing to
// keep alive. Only one job runs at a time — parallel bulk work against the same
// account is exactly what trips Discord's abuse heuristics.

import { sleep, isAbort, ApiError, setEventSink, configure as configureApi } from './api.js';
import * as discord from './discord.js';

const LOG_LIMIT = 400;
const RESULT_LIMIT = 5000;
const HISTORY_LIMIT = 8;

const listeners = new Set();
let active = null;
let history = [];
let flushTimer = null;

export function subscribe(listener) {
  listeners.add(listener);
  listener(snapshot());
  return () => listeners.delete(listener);
}

export function snapshot() {
  return { active: active?.job ?? null, history };
}

function broadcast({ immediate = false } = {}) {
  if (immediate) {
    clearTimeout(flushTimer);
    flushTimer = null;
    const state = snapshot();
    for (const listener of listeners) listener(state);
    chrome.storage.session.set({ jobs: state }).catch(() => {});
    return;
  }
  // Bulk jobs tick fast; coalesce so the UI isn't re-rendered per request.
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    broadcast({ immediate: true });
  }, 120);
}

// ---- job lifecycle ---------------------------------------------------------

function createJob(type, { title, subtitle = '', total = null, dryRun = false, meta = {} }) {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    title,
    subtitle,
    status: 'running',
    dryRun,
    meta,
    total,
    done: 0,
    ok: 0,
    failed: 0,
    skipped: 0,
    current: null,
    startedAt: Date.now(),
    endedAt: null,
    error: null,
    log: [],
    results: [],
  };
}

function log(job, level, text) {
  job.log.push({ t: Date.now(), level, text });
  if (job.log.length > LOG_LIMIT) job.log.splice(0, job.log.length - LOG_LIMIT);
}

function record(job, entry) {
  if (job.results.length < RESULT_LIMIT) job.results.push(entry);
}

/** Blocks while the job is paused; throws if it was cancelled meanwhile. */
async function gate(context) {
  while (context.paused && !context.controller.signal.aborted) {
    await sleep(200).catch(() => {});
  }
  if (context.controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
}

export function isBusy() {
  return Boolean(active);
}

export function cancel() {
  if (!active) return false;
  active.job.status = 'cancelling';
  active.controller.abort();
  broadcast({ immediate: true });
  return true;
}

export function setPaused(paused) {
  if (!active) return false;
  active.paused = paused;
  active.job.status = paused ? 'paused' : 'running';
  log(active.job, 'info', paused ? 'Paused' : 'Resumed');
  broadcast({ immediate: true });
  return true;
}

export function dismissHistory(id) {
  history = history.filter((job) => job.id !== id);
  broadcast({ immediate: true });
}

const RUNNERS = {
  'leave-guilds': runLeaveGuilds,
  relationships: runRelationships,
  'close-dms': runCloseDms,
  'delete-messages': runDeleteMessages,
  'scan-mutuals': runScanMutuals,
};

export async function start(type, payload, settings) {
  if (active) throw new Error('busy');
  const runner = RUNNERS[type];
  if (!runner) throw new Error(`unknown_job:${type}`);

  configureApi({
    minGap: settings.minGap,
    jitter: settings.jitter,
    maxRetries: settings.maxRetries,
  });

  const job = runner.describe(payload);
  const context = { job, controller: new AbortController(), paused: false, settings };
  active = context;
  setEventSink((event) => {
    log(job, event.level, event.text);
    broadcast();
  });
  broadcast({ immediate: true });

  // Bulk work spends most of its time asleep in rate-limit waits, which does
  // not count as activity — this keeps MV3 from evicting the worker mid-run.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20_000);

  (async () => {
    try {
      await runner(payload, context);
      job.status = 'done';
    } catch (error) {
      if (isAbort(error)) {
        job.status = 'cancelled';
        log(job, 'warn', 'Cancelled');
      } else {
        job.status = 'error';
        job.error = error instanceof ApiError ? error.message : String(error?.message || error);
        log(job, 'error', job.error);
      }
    } finally {
      clearInterval(keepAlive);
      setEventSink(null);
      job.endedAt = Date.now();
      job.current = null;
      history = [job, ...history].slice(0, HISTORY_LIMIT);
      active = null;
      broadcast({ immediate: true });
    }
  })();

  return job.id;
}

/** Shared per-item loop: pause/cancel handling, pacing and tallying. */
async function eachTarget(targets, context, handler) {
  const { job, controller, settings } = context;
  for (const target of targets) {
    await gate(context);
    job.current = target.label;
    broadcast();

    try {
      const outcome = await handler(target, controller.signal);
      if (outcome === 'skipped') job.skipped++;
      else job.ok++;
    } catch (error) {
      if (isAbort(error)) throw error;
      job.failed++;
      const reason = error instanceof ApiError ? error.message : String(error?.message || error);
      log(job, 'error', `${target.label}: ${reason}`);
      record(job, { id: target.id, label: target.label, status: 'failed', reason });
      if (reason === 'unauthorized' || reason === 'no_token') throw error;
    }

    job.done++;
    broadcast();
    if (job.done < targets.length) await sleep(settings.actionDelay + Math.random() * settings.jitter, controller.signal);
  }
}

// ---- runners ---------------------------------------------------------------

function runLeaveGuilds(payload, context) {
  const { job } = context;
  return eachTarget(payload.targets, context, async (target, signal) => {
    if (job.dryRun) {
      record(job, { id: target.id, label: target.label, status: 'would-leave' });
      log(job, 'info', `Would leave ${target.label}`);
      return;
    }
    await discord.leaveGuild(target.id, signal);
    record(job, { id: target.id, label: target.label, status: 'left' });
    log(job, 'ok', `Left ${target.label}`);
  });
}
runLeaveGuilds.describe = (payload) => {
  const count = payload.targets.length;
  return createJob('leave-guilds', {
    title: payload.dryRun ? 'Previewing server exits' : 'Leaving servers',
    subtitle: `${count} server${count === 1 ? '' : 's'}`,
    total: count,
    dryRun: payload.dryRun,
  });
};

function runRelationships(payload, context) {
  const { job } = context;
  const verbs = { remove: 'Removed', block: 'Blocked' };
  return eachTarget(payload.targets, context, async (target, signal) => {
    if (job.dryRun) {
      record(job, { id: target.id, label: target.label, status: `would-${payload.action}` });
      return;
    }
    if (payload.action === 'block') await discord.blockUser(target.id, signal);
    else await discord.removeRelationship(target.id, signal);
    record(job, { id: target.id, label: target.label, status: payload.action });
    log(job, 'ok', `${verbs[payload.action]} ${target.label}`);
  });
}
runRelationships.describe = (payload) => {
  const count = payload.targets.length;
  const titles = { remove: 'Removing relationships', block: 'Blocking users' };
  return createJob('relationships', {
    title: payload.dryRun ? 'Previewing changes' : titles[payload.action],
    subtitle: `${count} ${count === 1 ? 'person' : 'people'}`,
    total: count,
    dryRun: payload.dryRun,
    meta: { action: payload.action },
  });
};

function runCloseDms(payload, context) {
  const { job } = context;
  return eachTarget(payload.targets, context, async (target, signal) => {
    if (job.dryRun) {
      record(job, { id: target.id, label: target.label, status: 'would-close' });
      return;
    }
    await discord.closePrivateChannel(target.id, signal);
    record(job, { id: target.id, label: target.label, status: 'closed' });
    log(job, 'ok', `Closed ${target.label}`);
  });
}
runCloseDms.describe = (payload) => {
  const count = payload.targets.length;
  return createJob('close-dms', {
    title: payload.dryRun ? 'Previewing DM closures' : 'Closing conversations',
    subtitle: `${count} conversation${count === 1 ? '' : 's'}`,
    total: count,
    dryRun: payload.dryRun,
  });
};

function runScanMutuals(payload, context) {
  const { job } = context;
  return eachTarget(payload.targets, context, async (target, signal) => {
    const count = await discord.countMutualGuilds(target.id, signal);
    record(job, { id: target.id, label: target.label, status: 'scanned', mutualGuilds: count });
  });
}
runScanMutuals.describe = (payload) =>
  createJob('scan-mutuals', {
    title: 'Scanning mutual servers',
    subtitle: `${payload.targets.length} friends`,
    total: payload.targets.length,
  });

/**
 * Deletes messages across one or more scopes.
 *
 * Clearing several direct messages in one go is the common case, so the runner
 * walks a list of scopes rather than a single one. `scope` is still accepted
 * for the server-wide tool, which only ever targets one place.
 */
async function runDeleteMessages(payload, context) {
  const { job, controller, settings } = context;
  const { meId, limit } = payload;
  const signal = controller.signal;
  const sink = (event) => {
    log(job, event.level, event.text);
    broadcast();
  };

  const scopes = payload.scopes?.length
    ? payload.scopes
    : [{ scope: payload.scope, label: payload.scopeLabel || '', strategy: payload.strategy }];

  for (const [index, entry] of scopes.entries()) {
    if (limit && job.ok >= limit) break;
    if (scopes.length > 1) {
      log(job, 'info', `${entry.label || 'Conversation'} (${index + 1} of ${scopes.length})`);
    }
    await deleteInScope(entry, { job, context, meId, limit, signal, settings, sink, multi: scopes.length > 1 });
  }

  if (job.total == null || job.total < job.done) job.total = job.done;
  log(
    job,
    'ok',
    job.dryRun
      ? `Preview complete — ${job.ok} match${job.ok === 1 ? '' : 'es'}`
      : `Deleted ${job.ok} message${job.ok === 1 ? '' : 's'}`
  );
}

async function deleteInScope(entry, { job, context, meId, limit, signal, settings, sink, multi }) {
  const stream = discord.findMessages(
    { scope: entry.scope, filters: entry.filters ?? context.job.meta.filters, strategy: entry.strategy ?? 'auto' },
    { meId, signal, log: sink }
  );
  let reply;

  for (;;) {
    await gate(context);
    const { value, done } = await stream.next(reply);
    if (done) break;

    const { message, channelId, estimate } = value;
    // With several scopes the per-scope estimate is not the whole job, so the
    // bar stays indeterminate rather than lying about a total.
    if (!multi && estimate != null && job.total == null) job.total = Math.min(estimate, limit || estimate);
    job.current = entry.label ? `${entry.label}: ${preview(message)}` : preview(message);

    if (limit && job.ok >= limit) {
      log(job, 'info', `Reached the limit of ${limit} messages`);
      return;
    }

    if (job.dryRun) {
      job.ok++;
      job.done++;
      record(job, {
        id: message.id,
        channelId,
        conversation: entry.label || '',
        author: message.author?.username ?? 'unknown',
        timestamp: message.timestamp,
        content: message.content ?? '',
        attachments: message.attachments?.length ?? 0,
        status: 'would-delete',
      });
      // A preview never removes anything, so the finder must page past it.
      reply = { removed: false };
      broadcast();
      continue;
    }

    try {
      await discord.deleteMessage(channelId, message.id, signal);
      job.ok++;
      reply = { removed: true };
      record(job, { id: message.id, channelId, conversation: entry.label || '', content: preview(message), status: 'deleted' });
    } catch (error) {
      if (isAbort(error)) throw error;
      const status = error instanceof ApiError ? error.status : 0;
      if (status === 404) {
        job.skipped++;
        reply = { removed: true };
      } else if (status === 403) {
        job.skipped++;
        reply = { removed: false };
        log(job, 'warn', `No permission to delete ${message.id}`);
      } else {
        job.failed++;
        reply = { removed: false };
        const reason = error instanceof ApiError ? error.message : String(error?.message || error);
        log(job, 'error', `${message.id}: ${reason}`);
        if (reason === 'unauthorized' || reason === 'no_token') throw error;
        if (job.failed > 25) throw new Error('too_many_failures');
      }
    }

    job.done++;
    broadcast();
    await sleep(settings.deleteDelay + Math.random() * settings.jitter, signal);
  }
}

runDeleteMessages.describe = (payload) => {
  const count = payload.scopes?.length ?? 1;
  return createJob('delete-messages', {
    title: payload.dryRun ? 'Previewing matches' : 'Deleting messages',
    subtitle: count > 1 ? `${count} conversations` : payload.scopeLabel || '',
    total: null,
    dryRun: payload.dryRun,
    meta: { scopeLabel: payload.scopeLabel, filters: payload.filters, scopes: count },
  });
};

const preview = (message) => {
  const text = (message.content || '').replace(/\s+/g, ' ').trim();
  if (text) return text.length > 70 ? `${text.slice(0, 70)}…` : text;
  const attachments = message.attachments?.length ?? 0;
  return attachments ? `${attachments} attachment${attachments === 1 ? '' : 's'}` : '(empty message)';
};

/** Recovers the UI's view of the world after a worker restart. */
export async function restore() {
  const { jobs } = await chrome.storage.session.get('jobs');
  if (!jobs) return;
  history = (jobs.history || []).slice(0, HISTORY_LIMIT);
  if (jobs.active) {
    const stale = { ...jobs.active, status: 'interrupted', endedAt: Date.now(), current: null };
    log(stale, 'warn', 'The extension worker restarted, so this run stopped early.');
    history = [stale, ...history].slice(0, HISTORY_LIMIT);
  }
  broadcast({ immediate: true });
}
