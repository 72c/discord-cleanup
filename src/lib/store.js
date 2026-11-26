// Shared application state plus a minimal event bus.
//
// Views read `state`, call the loaders when they need data, and subscribe to
// the events they care about. Nothing here touches the DOM.

import { call } from './bridge.js';

export const state = {
  connected: false,
  user: null,
  settings: {},
  guilds: null,
  relationships: null,
  dms: null,
  channelsByGuild: new Map(),
  jobs: { active: null, history: [] },
  /** Per-view selections, kept across navigation. */
  selection: { guilds: new Set(), friends: new Set(), dms: new Set() },
  /** Last message-tool configuration, so the panel survives a view switch. */
  messageConfig: null,
};

const bus = new Map();

export function on(event, listener) {
  if (!bus.has(event)) bus.set(event, new Set());
  bus.get(event).add(listener);
  return () => bus.get(event).delete(listener);
}

export function emit(event, detail) {
  for (const listener of bus.get(event) || []) listener(detail);
}

// ---- loaders ---------------------------------------------------------------
//
// Each cache is filled once and reused until something asks for a refresh.

export async function loadGuilds({ force = false } = {}) {
  if (state.guilds && !force) return state.guilds;
  const { guilds } = await call('guilds');
  state.guilds = guilds;
  emit('guilds');
  return guilds;
}

export async function loadRelationships({ force = false } = {}) {
  if (state.relationships && !force) return state.relationships;
  const { relationships } = await call('relationships');
  // Mutual-server counts are expensive, so carry any we already scanned.
  const previous = new Map((state.relationships || []).map((r) => [r.id, r.mutualGuilds]));
  state.relationships = relationships.map((r) => ({ ...r, mutualGuilds: previous.get(r.id) ?? null }));
  emit('relationships');
  return state.relationships;
}

export async function loadDms({ force = false } = {}) {
  if (state.dms && !force) return state.dms;
  const { channels } = await call('dms');
  state.dms = channels;
  emit('dms');
  return channels;
}

export async function loadGuildChannels(guildId, { force = false } = {}) {
  if (state.channelsByGuild.has(guildId) && !force) return state.channelsByGuild.get(guildId);
  const { channels } = await call('guildChannels', { guildId });
  state.channelsByGuild.set(guildId, channels);
  return channels;
}

export async function saveSettings(patch) {
  state.settings = await call('saveSettings', { patch });
  emit('settings');
  return state.settings;
}

export function invalidate(...keys) {
  for (const key of keys) {
    if (key === 'channels') state.channelsByGuild.clear();
    else state[key] = null;
  }
}
