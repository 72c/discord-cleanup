// Endpoint wrappers and the message finder.
//
// The finder is the heart of the message tools: it turns a scope + a filter set
// into a stream of messages, using either Discord's search index (fast) or a
// straight history walk (slow, but always available).

import { api, request, sleep, ApiError } from './api.js';

export const DISCORD_EPOCH = 1420070400000n;

export const dateToSnowflake = (ms) => (((BigInt(Math.floor(ms)) - DISCORD_EPOCH) << 22n)).toString();
export const snowflakeToMs = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);

/** Channel types that hold messages we could plausibly delete. */
const TEXTUAL_CHANNELS = new Set([0, 1, 3, 5, 10, 11, 12, 15]);
/** Join/leave/call/rename notices — Discord refuses to delete these. */
const SYSTEM_MESSAGE_TYPES = new Set([1, 2, 3, 4, 5, 14, 15, 16, 17]);

// ---- account ---------------------------------------------------------------

export async function getMe() {
  const user = await api('/users/@me');
  return {
    id: user.id,
    username: user.username,
    name: user.global_name || user.username,
    avatar: user.avatar,
    discriminator: user.discriminator,
  };
}

// ---- guilds ----------------------------------------------------------------

export async function listGuilds() {
  const out = [];
  let after = '0';
  for (;;) {
    const page = await api(`/users/@me/guilds?limit=200&with_counts=true&after=${after}`);
    out.push(...page);
    if (page.length < 200) break;
    after = page[page.length - 1].id;
  }
  return out.map((g) => ({
    id: g.id,
    name: g.name,
    icon: g.icon,
    owner: Boolean(g.owner),
    members: g.approximate_member_count ?? null,
    online: g.approximate_presence_count ?? null,
    joinedAt: null,
  }));
}

export const leaveGuild = (id, signal) =>
  request(`/users/@me/guilds/${id}`, { method: 'DELETE', body: { lurking: false }, signal });

export async function listGuildChannels(guildId) {
  const channels = await api(`/guilds/${guildId}/channels`);
  return channels
    .filter((c) => TEXTUAL_CHANNELS.has(c.type))
    .map((c) => ({ id: c.id, name: c.name, type: c.type, parentId: c.parent_id, position: c.position }))
    .sort((a, b) => a.position - b.position);
}

// ---- relationships ---------------------------------------------------------

export const RELATIONSHIP = { NONE: 0, FRIEND: 1, BLOCKED: 2, INCOMING: 3, OUTGOING: 4, IMPLICIT: 5 };

/** Bulk-removal filters accepted by DELETE /users/@me/relationships. */
export const REQUEST_FILTER = { SPAM: 1, IGNORED: 2 };

export async function listRelationships() {
  const rows = await api('/users/@me/relationships');
  return rows
    // IMPLICIT entries are affinity records Discord keeps for ranking, not
    // relationships the user made; showing them would be noise.
    .filter((r) => r.type !== RELATIONSHIP.IMPLICIT)
    .map((r) => ({
      id: r.id,
      type: r.type,
      nickname: r.nickname ?? null,
      since: r.since ? Date.parse(r.since) : snowflakeToMs(r.id),
      isSpam: Boolean(r.is_spam_request),
      isStranger: Boolean(r.stranger_request),
      isIgnored: Boolean(r.user_ignored),
      user: {
        id: r.user.id,
        username: r.user.username,
        name: r.user.global_name || r.user.username,
        avatar: r.user.avatar,
        discriminator: r.user.discriminator,
      },
      mutualGuilds: null,
    }));
}

export const removeRelationship = (id, signal) =>
  request(`/users/@me/relationships/${id}`, { method: 'DELETE', signal });

export const blockUser = (id, signal) =>
  request(`/users/@me/relationships/${id}`, { method: 'PUT', body: { type: RELATIONSHIP.BLOCKED }, signal });

/** Mutual-server counts are per-user, so this is deliberately opt-in. */
export async function countMutualGuilds(userId, signal) {
  try {
    const profile = await api(`/users/${userId}/profile?with_mutual_guilds=true&with_mutual_friends=false`, { signal });
    return profile?.mutual_guilds?.length ?? 0;
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

// ---- direct messages -------------------------------------------------------

export async function listPrivateChannels() {
  const channels = await api('/users/@me/channels');
  return channels
    .map((c) => ({
      id: c.id,
      type: c.type,
      name: c.name || null,
      icon: c.icon || null,
      ownerId: c.owner_id ?? null,
      recipients: (c.recipients || []).map((u) => ({
        id: u.id,
        username: u.username,
        name: u.global_name || u.username,
        avatar: u.avatar,
      })),
      lastMessageAt: c.last_message_id ? snowflakeToMs(c.last_message_id) : null,
    }))
    .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));
}

export const closePrivateChannel = (id, signal) => request(`/channels/${id}`, { method: 'DELETE', signal });

// ---- messages --------------------------------------------------------------

export const deleteMessage = (channelId, messageId, signal) =>
  request(`/channels/${channelId}/messages/${messageId}`, { method: 'DELETE', signal });

/** Translates the UI's filter object into the query Discord's search accepts. */
function searchParams(filters, meId, { offset = 0, channelId = null } = {}) {
  const params = new URLSearchParams();
  if (channelId) params.set('channel_id', channelId);

  if (filters.authorMode === 'me') params.append('author_id', meId);
  else if (filters.authorMode === 'ids') for (const id of filters.authorIds) params.append('author_id', id);

  if (filters.mentionsIds?.length) for (const id of filters.mentionsIds) params.append('mentions', id);
  if (filters.contentIncludes && !filters.useRegex) params.set('content', filters.contentIncludes);
  for (const has of filters.has || []) params.append('has', has);

  const { minId, maxId } = boundIds(filters);
  if (minId) params.set('min_id', minId);
  if (maxId) params.set('max_id', maxId);

  params.set('include_nsfw', 'true');
  params.set('sort_by', 'timestamp');
  params.set('sort_order', filters.order === 'oldest' ? 'asc' : 'desc');
  if (offset) params.set('offset', String(offset));
  return params;
}

function boundIds(filters) {
  let minId = filters.afterId || null;
  let maxId = filters.beforeId || null;
  if (!minId && filters.afterDate) minId = dateToSnowflake(Date.parse(`${filters.afterDate}T00:00:00Z`));
  if (!maxId && filters.beforeDate) maxId = dateToSnowflake(Date.parse(`${filters.beforeDate}T23:59:59Z`));
  return { minId, maxId };
}

/** Final say on whether a message is a target — search is a coarse pre-filter. */
export function matchesFilters(message, filters, meId) {
  if (!filters.includeSystem && SYSTEM_MESSAGE_TYPES.has(message.type)) return false;
  if (!filters.includePinned && message.pinned) return false;

  if (filters.authorMode === 'me' && message.author?.id !== meId) return false;
  if (filters.authorMode === 'ids' && !filters.authorIds.includes(message.author?.id)) return false;

  const content = message.content || '';

  if (filters.useRegex && filters.contentIncludes) {
    let pattern;
    try {
      pattern = new RegExp(filters.contentIncludes, filters.regexFlags || 'i');
    } catch {
      return false;
    }
    if (!pattern.test(content)) return false;
  } else if (filters.contentIncludes && !content.toLowerCase().includes(filters.contentIncludes.toLowerCase())) {
    return false;
  }

  if (filters.contentExcludes && content.toLowerCase().includes(filters.contentExcludes.toLowerCase())) return false;

  const attachments = message.attachments?.length ?? 0;
  const embeds = message.embeds?.length ?? 0;
  if (filters.attachmentMode === 'only' && attachments === 0) return false;
  if (filters.attachmentMode === 'none' && attachments > 0) return false;
  if (filters.embedMode === 'only' && embeds === 0) return false;
  if (filters.embedMode === 'none' && embeds > 0) return false;

  const length = content.trim().length;
  if (filters.minLength != null && length < filters.minLength) return false;
  if (filters.maxLength != null && length > filters.maxLength) return false;

  const { minId, maxId } = boundIds(filters);
  if (minId && BigInt(message.id) < BigInt(minId)) return false;
  if (maxId && BigInt(message.id) > BigInt(maxId)) return false;

  return true;
}

/** Search returns each hit wrapped in a little slice of surrounding context. */
export const flattenHits = (page) =>
  (page.messages || []).map((group) => group.find((m) => m.hit) ?? group[0]).filter(Boolean);

/**
 * Streams matching messages.
 *
 * The consumer drives it: `await it.next({ removed })` reports whether the
 * previous message actually left the channel. Search results are offset-paged,
 * so anything we *keep* has to be stepped over while anything we delete
 * collapses the result set back toward offset 0.
 *
 * @yields {{ message: object, channelId: string, estimate: number|null }}
 */
export async function* findMessages({ scope, filters, strategy }, { meId, signal, log }) {
  // Walking history is only possible inside one channel; server-wide work has
  // to go through the search index.
  const canScan = scope.type === 'channel' && Boolean(scope.channelId);
  if (strategy === 'scan' && canScan) {
    yield* historyStream(scope.channelId, { filters, meId, signal, log });
    return;
  }
  const endpoint = scope.guildId
    ? `/guilds/${scope.guildId}/messages/search`
    : `/channels/${scope.channelId}/messages/search`;
  yield* searchStream(endpoint, scope.guildId ? scope.channelId : null, { filters, meId, signal, log });
}

async function* searchStream(endpoint, channelId, { filters, meId, signal, log }) {
  let offset = 0;
  let estimate = null;
  let emptyPages = 0;

  for (;;) {
    const params = searchParams(filters, meId, { offset, channelId });
    const { status, data } = await request(`${endpoint}?${params}`, { signal });

    // 202 means the index is still being built for this guild.
    if (status === 202) {
      const wait = (data?.retry_after ?? 2) * 1000 + 500;
      log?.({ level: 'wait', text: `Search index warming up — retrying in ${Math.round(wait / 1000)}s` });
      await sleep(wait, signal);
      continue;
    }

    estimate = data?.total_results ?? estimate;
    const hits = flattenHits(data);
    if (hits.length === 0) {
      // A page can come back empty while later pages still hold results, but
      // two in a row means we have genuinely walked off the end.
      if (++emptyPages >= 2 || offset === 0) return;
      offset = 0;
      continue;
    }
    emptyPages = 0;

    let skipped = 0;
    for (const message of hits) {
      if (!matchesFilters(message, filters, meId)) {
        skipped++;
        continue;
      }
      const reply = yield { message, channelId: message.channel_id, estimate };
      if (!reply?.removed) skipped++;
    }

    // Nothing on this page moved, so advance past it to avoid spinning.
    offset = skipped === hits.length ? offset + hits.length : Math.max(0, skipped);
    if (offset > 5000) offset = 0;
  }
}

async function* historyStream(channelId, { filters, meId, signal, log }) {
  const ascending = filters.order === 'oldest';
  const { minId, maxId } = boundIds(filters);
  let cursor = ascending ? minId || '0' : maxId || null;
  let scanned = 0;

  for (;;) {
    const params = new URLSearchParams({ limit: '100' });
    if (ascending) params.set('after', cursor ?? '0');
    else if (cursor) params.set('before', cursor);

    const page = await api(`/channels/${channelId}/messages?${params}`, { signal });
    if (!page?.length) return;

    // The endpoint always returns newest-first; walking forward needs it flipped.
    const ordered = ascending ? [...page].reverse() : page;
    cursor = ordered[ordered.length - 1].id;
    scanned += page.length;
    if (scanned % 500 === 0) log?.({ level: 'info', text: `Scanned ${scanned.toLocaleString()} messages` });

    for (const message of ordered) {
      if (!ascending && minId && BigInt(message.id) < BigInt(minId)) return;
      if (ascending && maxId && BigInt(message.id) > BigInt(maxId)) return;
      if (!matchesFilters(message, filters, meId)) continue;
      yield { message, channelId, estimate: null };
    }

    if (page.length < 100) return;
  }
}

/** Cheap count for the "preview" button, without walking the whole channel. */
export async function estimateMatches({ scope, filters }, { meId, signal }) {
  const endpoint =
    scope.type === 'guild' || scope.guildId
      ? `/guilds/${scope.guildId}/messages/search`
      : `/channels/${scope.channelId}/messages/search`;
  const params = searchParams(filters, meId, { channelId: scope.guildId ? scope.channelId : null });
  const { status, data } = await request(`${endpoint}?${params}`, { signal });
  if (status === 202) return { pending: true, total: null };
  return { pending: false, total: data?.total_results ?? 0, sample: flattenHits(data).slice(0, 8) };
}

/**
 * The account's sidebar configuration.
 *
 * `guild_folders` is both the folder list and the sidebar order. Per the API
 * docs, an entry with a null id and a single guild is that guild's *position*
 * rather than a real folder — so the flattened id list is the order the client
 * paints, and only multi-guild or named entries are folders worth drawing.
 *
 * The JSON settings endpoint is deprecated in favour of a protobuf blob, so
 * this degrades to an empty result rather than failing the page.
 */
export async function listGuildFolders() {
  let raw;
  try {
    raw = (await api('/users/@me/settings'))?.guild_folders;
  } catch {
    return { folders: [], order: [] };
  }
  if (!Array.isArray(raw)) return { folders: [], order: [] };

  const order = [];
  const folders = [];

  for (const [index, entry] of raw.entries()) {
    const guildIds = (entry.guild_ids || []).map(String);
    if (!guildIds.length) continue;
    order.push(...guildIds);

    const isPosition = entry.id == null && guildIds.length === 1;
    if (isPosition) continue;

    folders.push({
      id: String(entry.id ?? `folder-${index}`),
      name: entry.name || null,
      color: typeof entry.color === 'number' ? `#${entry.color.toString(16).padStart(6, '0')}` : null,
      guildIds,
    });
  }

  return { folders, order };
}

/**
 * Clears pending friend requests in one call.
 *
 * Discord only allows bulk removal of INCOMING_REQUEST, optionally narrowed by
 * filter: 1 = flagged as spam, 2 = from ignored users. One request instead of
 * one per person is a large saving against the rate limits.
 */
export function bulkRemoveRequests({ filters = [], signal } = {}) {
  const params = new URLSearchParams({ relationship_type: String(RELATIONSHIP.INCOMING) });
  return request(`/users/@me/relationships?${params}`, {
    method: 'DELETE',
    body: filters.length ? { filters } : undefined,
    signal,
  });
}
