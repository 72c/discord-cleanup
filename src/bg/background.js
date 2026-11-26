// Service worker entry: credentials, request routing, job supervision.

import { setToken, hasToken, ApiError } from './api.js';
import * as discord from './discord.js';
import * as jobs from './jobs.js';
import { getSettings, setSettings, resetSettings } from './settings.js';

// ---- credentials -----------------------------------------------------------
//
// The auth header is lifted from Discord's own API calls in a tab the user
// already has open. It never leaves the machine and is held in session storage,
// which the browser clears on shutdown.

let lastSeenToken = null;

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return; // our own fetches, not the Discord client's
    const header = details.requestHeaders?.find((h) => h.name.toLowerCase() === 'authorization');
    const value = header?.value;
    // OAuth bearer tokens belong to embedded apps, not to the user's session.
    if (!value || value.startsWith('Bearer ') || value === lastSeenToken) return;

    const wasConnected = hasToken();
    lastSeenToken = value;
    me = null; // the account may have changed
    setToken(value);
    chrome.storage.session.set({ token: value }).catch(() => {});
    if (!wasConnected) notify({ type: 'connection', connected: true });
  },
  { urls: ['https://discord.com/api/*'] },
  ['requestHeaders', 'extraHeaders']
);

async function ready() {
  if (hasToken()) return;
  const { token } = await chrome.storage.session.get('token');
  if (token) setToken(token);
}

// `/users/@me` is needed by several handlers; one lookup per session is plenty.
let me = null;
async function whoAmI() {
  if (!me) me = await discord.getMe();
  return me;
}

// Warm start after the worker is evicted and revived.
chrome.storage.session.get('token').then(({ token }) => {
  if (!token) return;
  lastSeenToken = token;
  setToken(token);
});
jobs.restore();

// ---- live updates ----------------------------------------------------------

const ports = new Set();

function notify(message) {
  for (const port of ports) {
    try {
      port.postMessage(message);
    } catch {
      ports.delete(port);
    }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'live') return;
  ports.add(port);
  const unsubscribe = jobs.subscribe((state) => {
    try {
      port.postMessage({ type: 'jobs', state });
    } catch {
      /* port closed mid-broadcast */
    }
  });
  // An open port also keeps the worker warm while a job is running.
  port.onMessage.addListener((message) => {
    if (message?.type === 'ping') port.postMessage({ type: 'pong' });
  });
  port.onDisconnect.addListener(() => {
    unsubscribe();
    ports.delete(port);
  });
});

// ---- request routing -------------------------------------------------------

const HANDLERS = {
  async bootstrap() {
    await ready();
    const settings = await getSettings();
    if (!hasToken()) return { connected: false, settings };
    return { connected: true, user: await whoAmI(), settings, jobs: jobs.snapshot() };
  },

  async guilds() {
    await ready();
    return { guilds: await discord.listGuilds() };
  },

  async guildFolders() {
    await ready();
    return await discord.listGuildFolders();
  },

  async clearRequests({ filters }) {
    await ready();
    await discord.bulkRemoveRequests({ filters });
    return {};
  },

  async relationships() {
    await ready();
    return { relationships: await discord.listRelationships() };
  },

  async dms() {
    await ready();
    return { channels: await discord.listPrivateChannels() };
  },

  async guildChannels({ guildId }) {
    await ready();
    return { channels: await discord.listGuildChannels(guildId) };
  },

  async estimate({ scope, filters }) {
    await ready();
    return await discord.estimateMatches({ scope, filters }, { meId: (await whoAmI()).id });
  },

  /** Counts across several conversations in one round trip. */
  async estimateMany({ scopes, filters }) {
    await ready();
    const meId = (await whoAmI()).id;
    const per = [];
    let total = 0;
    let pending = false;
    for (const entry of scopes) {
      try {
        const result = await discord.estimateMatches({ scope: entry.scope, filters }, { meId });
        if (result.pending) pending = true;
        else total += result.total ?? 0;
        per.push({ label: entry.label, total: result.total ?? 0, pending: Boolean(result.pending) });
      } catch (error) {
        per.push({ label: entry.label, total: 0, error: error.message });
      }
    }
    return { total, pending, per };
  },

  async startJob({ type, payload }) {
    await ready();
    if (jobs.isBusy()) throw new Error('busy');
    const settings = await getSettings();
    if (type === 'delete-messages') payload = { ...payload, meId: (await whoAmI()).id };
    return { id: await jobs.start(type, payload, settings) };
  },

  cancelJob: () => ({ cancelled: jobs.cancel() }),
  pauseJob: ({ paused }) => ({ paused: jobs.setPaused(paused) }),
  dismissJob: ({ id }) => {
    jobs.dismissHistory(id);
    return {};
  },
  jobState: () => jobs.snapshot(),

  getSettings: () => getSettings(),
  saveSettings: ({ patch }) => setSettings(patch),
  resetSettings: () => resetSettings(),

  async openDiscord() {
    const [tab] = await chrome.tabs.query({ url: 'https://discord.com/*' });
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.tabs.reload(tab.id);
      await chrome.windows.update(tab.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: 'https://discord.com/channels/@me' });
    }
    return {};
  },

  async disconnect() {
    setToken(null);
    me = null;
    await chrome.storage.session.remove('token');
    return {};
  },
};

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  const handler = HANDLERS[message?.type];
  if (!handler) {
    reply({ ok: false, error: `unknown_request:${message?.type}` });
    return false;
  }
  Promise.resolve(handler(message.payload || {}))
    .then((data) => reply({ ok: true, data }))
    .catch((error) =>
      reply({
        ok: false,
        error: error instanceof ApiError ? error.message : String(error?.message || error),
        status: error?.status ?? 0,
      })
    );
  return true; // response is async
});
