// Messages — targeted bulk deletion.
//
// The old layout was six equal sections of controls, which made a job that is
// usually "wipe my old files out of #general" feel like filling in a form. It
// is three steps now — where, what, how far back — each answerable by tapping
// a chip, with a sentence at the foot that reads back exactly what will
// happen. Nothing was dropped: every filter still exists, folded into Fine
// tuning, and the presets and the fine controls write to the same object, so
// touching either keeps the other honest.

import { h, add, icon, clear } from '../../lib/dom.js';
import { call } from '../../lib/bridge.js';
import { state, on, loadDms, loadGuilds, loadGuildChannels } from '../../lib/store.js';
import {
  field, pair, input, select, toggle, stats, stat, toast, skeleton,
  h2, hint, divider, notice, fold, step,
} from '../ui.js';
import { runJob, phraseFor } from '../../lib/run.js';
import { progressCard } from '../app.js';
import { num, plural, explain, clock, dateOnly, guildIcon, userAvatar, groupIcon } from '../../lib/format.js';
import { channelLabel } from './conversations.js';

const GROUP = 3;

const HAS = [
  { value: 'link', label: 'Links' },
  { value: 'embed', label: 'Embeds' },
  { value: 'file', label: 'Files' },
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Video' },
  { value: 'sound', label: 'Audio' },
  { value: 'sticker', label: 'Stickers' },
];

const SCOPES = [
  { value: 'dm', label: 'A direct message', sub: 'One conversation', glyph: 'dms' },
  { value: 'channel', label: 'One channel in a server', sub: 'A single channel', glyph: 'hash' },
  { value: 'guild', label: 'Every channel in a server', sub: 'The whole server', glyph: 'servers' },
];

/**
 * What to delete. Each preset owns exactly three fields, so whether one is
 * lit can be read straight back off the filter rather than tracked alongside
 * it — which is what stops the chips and Fine tuning from drifting apart.
 */
const WHAT = [
  { id: 'all', label: 'Everything', glyph: 'dms', phrase: 'every message', patch: { has: [], attachmentMode: 'any', embedMode: 'any' } },
  { id: 'text', label: 'Text only', glyph: 'text', phrase: 'text messages', patch: { has: [], attachmentMode: 'none', embedMode: 'any' } },
  { id: 'files', label: 'Files & images', glyph: 'download', phrase: 'files and images', patch: { has: [], attachmentMode: 'only', embedMode: 'any' } },
  { id: 'links', label: 'Links', glyph: 'link', phrase: 'links', patch: { has: ['link'], attachmentMode: 'any', embedMode: 'any' } },
];

/** How far back. Days become a before-date; the ID bounds override both. */
const WHEN = [
  { id: 'any', label: 'Any time', phrase: '', days: 0 },
  { id: 'd30', label: '30+ days old', phrase: ' older than 30 days', days: 30 },
  { id: 'm6', label: '6+ months old', phrase: ' older than 6 months', days: 182 },
  { id: 'y1', label: 'A year or more', phrase: ' older than a year', days: 365 },
];

const isoDaysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const defaults = () => ({
  scopeKind: 'dm',
  channelId: null,
  guildId: null,
  scopeLabel: '',
  strategy: 'auto',
  limit: 0,
  dryRun: state.settings.defaultDryRun !== false,
  filters: {
    authorMode: 'me',
    authorIds: [],
    mentionsIds: [],
    contentIncludes: '',
    contentExcludes: '',
    useRegex: false,
    regexFlags: 'i',
    has: [],
    attachmentMode: 'any',
    embedMode: 'any',
    minLength: null,
    maxLength: null,
    afterDate: '',
    beforeDate: '',
    afterId: '',
    beforeId: '',
    includePinned: state.settings.skipPinned === false,
    includeSystem: false,
    order: 'newest',
  },
});

const sameSet = (a, b) => a.length === b.length && a.every((v) => b.includes(v));

export default {
  id: 'messages',
  tagline: 'Delete your own messages.',

  mount(shell) {
    const { content, actionSlot } = shell;
    const base = defaults();
    const config = { ...base, ...(state.messageConfig || {}) };
    config.filters = { ...base.filters, ...(state.messageConfig?.filters || {}) };
    state.messageConfig = config;

    let preview = null;
    let counting = false;
    let tuning = false;

    // Lists arrive asynchronously. Each one is fetched at most once, and the
    // screen redraws when it lands rather than patching a slot in place.
    const cache = { dms: null, guilds: null, channels: null, channelsFor: null };
    const inFlight = new Set();

    function need(key, loader) {
      if (cache[key]) return cache[key];
      if (!inFlight.has(key)) {
        inFlight.add(key);
        loader()
          .then((rows) => {
            cache[key] = rows;
            render();
          })
          .catch((error) => toast('Could not load', { text: explain(error.message), kind: 'error' }))
          .finally(() => inFlight.delete(key));
      }
      return null;
    }

    const scopeOf = () =>
      config.scopeKind === 'guild'
        ? { type: 'guild', guildId: config.guildId, channelId: null }
        : { type: 'channel', guildId: config.scopeKind === 'channel' ? config.guildId : null, channelId: config.channelId };

    const ready = () => Boolean(config.scopeKind === 'guild' ? config.guildId : config.channelId);

    const stale = () => {
      preview = null;
    };

    // ---- presets -----------------------------------------------------------

    const whatId = () => {
      const f = config.filters;
      const hit = WHAT.find(
        (option) =>
          sameSet(f.has, option.patch.has) &&
          f.attachmentMode === option.patch.attachmentMode &&
          f.embedMode === option.patch.embedMode
      );
      return hit?.id ?? 'custom';
    };

    const whenId = () => {
      const f = config.filters;
      if (f.afterDate || f.afterId || f.beforeId) return 'custom';
      if (!f.beforeDate) return 'any';
      const hit = WHEN.find((option) => option.days && f.beforeDate === isoDaysAgo(option.days));
      return hit?.id ?? 'custom';
    };

    /** How many fine controls are carrying a non-default value. */
    function tunedCount() {
      const f = config.filters;
      const d = defaults().filters;
      let n = 0;
      if (f.contentIncludes) n += 1;
      if (f.contentExcludes) n += 1;
      if (f.minLength != null || f.maxLength != null) n += 1;
      if (f.afterDate) n += 1;
      if (f.afterId || f.beforeId) n += 1;
      if (config.limit) n += 1;
      if (f.order !== 'newest') n += 1;
      if (config.scopeKind !== 'guild' && config.strategy !== 'auto') n += 1;
      if (f.includePinned !== d.includePinned) n += 1;
      if (f.includeSystem) n += 1;
      return n;
    }

    /** The chips for one preset row, as a list so a Custom chip can join them. */
    function chips(options, activeId, onPick) {
      return options.map((option) =>
        add(
          h('button.chip', {
            type: 'button',
            class: option.id === activeId ? 'is-on' : '',
            'aria-pressed': String(option.id === activeId),
            onClick: () => onPick(option),
          }),
          option.glyph ? add(h('span.chip__icon'), icon(option.glyph, 14)) : null,
          h('span', { text: option.label })
        )
      );
    }

    /** The lit-up "Custom" chip is a door into Fine tuning, not a preset. */
    const customChip = (lit) =>
      add(
        h('button.chip', {
          type: 'button',
          class: lit ? 'is-on' : '',
          'aria-pressed': String(lit),
          title: 'Set this by hand in Fine tuning',
          onClick: () => {
            tuning = true;
            render();
          },
        }),
        add(h('span.chip__icon'), icon('settings', 14)),
        h('span', { text: 'Custom' })
      );

    // ---- step 1: where -----------------------------------------------------

    function whereStep() {
      const kind = select(SCOPES, config.scopeKind, (value) => {
        config.scopeKind = value;
        config.channelId = null;
        config.guildId = null;
        config.scopeLabel = '';
        cache.channels = null;
        cache.channelsFor = null;
        stale();
        render();
      }, { glyph: SCOPES.find((s) => s.value === config.scopeKind)?.glyph || 'search' });

      if (config.scopeKind === 'dm') {
        const dms = need('dms', () => loadDms());
        if (!dms) return [kind, skeleton(1)];
        const options = dms.map((channel) => ({
          value: channel.id,
          label: channelLabel(channel),
          sub: channel.type === GROUP ? `${num(channel.recipients.length + 1)} people` : 'Direct message',
          iconUrl:
            channel.type === GROUP
              ? groupIcon(channel.id, channel.icon)
              : userAvatar(channel.recipients[0]?.id, channel.recipients[0]?.avatar),
          round: channel.type !== GROUP,
          avatar: true,
          search: `${channelLabel(channel)} ${channel.recipients.map((u) => u.username).join(' ')}`,
        }));
        return [
          kind,
          select(options, config.channelId || '', (value, option) => {
            config.channelId = value || null;
            config.scopeLabel = option?.label ?? '';
            stale();
            render();
          }, { placeholder: 'Choose a conversation…', empty: 'No open conversations', glyph: 'dms' }),
        ];
      }

      const guilds = need('guilds', () => loadGuilds());
      if (!guilds) return [kind, skeleton(1)];

      const guildOptions = [...guilds]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((guild) => ({
          value: guild.id,
          label: guild.name,
          iconUrl: guildIcon(guild.id, guild.icon),
          avatar: true,
        }));

      const guildPick = select(guildOptions, config.guildId || '', (value, option) => {
        config.guildId = value || null;
        config.channelId = null;
        config.scopeLabel = option?.label ?? '';
        cache.channels = null;
        cache.channelsFor = null;
        stale();
        render();
      }, { placeholder: 'Choose a server…', empty: 'No servers', glyph: 'servers' });

      if (config.scopeKind === 'guild' || !config.guildId) return [kind, guildPick];

      if (cache.channelsFor !== config.guildId) {
        cache.channels = null;
        cache.channelsFor = config.guildId;
      }
      const channels = need('channels', () => loadGuildChannels(config.guildId));
      if (!channels) return [kind, guildPick, skeleton(1)];

      const channelOptions = channels.map((channel) => ({
        value: channel.id,
        label: `#${channel.name}`,
        glyph: 'hash',
      }));
      const guildName = guildOptions.find((option) => option.value === config.guildId)?.label ?? '';

      return [
        kind,
        guildPick,
        select(channelOptions, config.channelId || '', (value, option) => {
          config.channelId = value || null;
          config.scopeLabel = value ? `${guildName} › ${option.label}` : guildName;
          stale();
          render();
        }, { placeholder: 'Choose a channel…', empty: 'No channels you can read', glyph: 'hash' }),
      ];
    }

    // ---- steps 2 and 3: what, and how far back -----------------------------

    function whatStep() {
      const f = config.filters;
      const rows = [
        add(
          h('div.chips'),
          ...chips(WHAT, whatId(), (option) => {
            Object.assign(f, { ...option.patch, has: [...option.patch.has] });
            stale();
            render();
          }),
          customChip(whatId() === 'custom')
        ),
        select(
          [
            { value: 'me', label: 'Only my messages', sub: 'The safe default', glyph: 'user' },
            { value: 'ids', label: 'Specific people', sub: 'By user ID', glyph: 'friends' },
            { value: 'anyone', label: 'Anyone', sub: 'Needs Manage Messages', glyph: 'servers' },
          ],
          f.authorMode,
          (value) => {
            f.authorMode = value;
            stale();
            render();
          },
          { small: true, glyph: 'user' }
        ),
      ];

      if (f.authorMode === 'ids') {
        rows.push(
          input({
            value: f.authorIds.join(', '),
            placeholder: '123456789012345678, 234567890123456789',
            mono: true,
            onInput: (value) => {
              f.authorIds = value.split(/[\s,]+/).filter(Boolean);
              stale();
            },
          }),
          hint('Comma separated. Turn on developer mode in Discord to copy IDs.')
        );
      }
      if (f.authorMode === 'anyone') {
        rows.push(
          notice('Only works in channels where you hold Manage Messages. Everything else is skipped.', {
            glyph: 'warn',
            kind: 'warn',
          })
        );
      }
      return rows;
    }

    function whenStep() {
      const f = config.filters;
      return add(
        h('div.chips'),
        ...chips(WHEN, whenId(), (option) => {
          f.beforeDate = option.days ? isoDaysAgo(option.days) : '';
          f.afterDate = '';
          f.afterId = '';
          f.beforeId = '';
          stale();
          render();
        }),
        customChip(whenId() === 'custom')
      );
    }

    // ---- fine tuning -------------------------------------------------------

    function tuningBody() {
      const f = config.filters;
      const box = h('div');

      add(
        box,
        h2('What it says'),
        field(f.useRegex ? 'Matches pattern' : 'Contains text', input({
          value: f.contentIncludes,
          placeholder: f.useRegex ? '^gg\\b|\\bwow\\b' : 'leave blank to match everything',
          mono: f.useRegex,
          onInput: (value) => {
            f.contentIncludes = value;
            stale();
          },
        })),
        toggle({
          title: 'Regular expression',
          desc: f.useRegex
            ? 'Runs locally after Discord returns results, so it cannot narrow the search itself — expect slower runs on big channels.'
            : 'Treat the text above as a pattern.',
          checked: f.useRegex,
          onChange: (checked) => {
            f.useRegex = checked;
            stale();
            render();
          },
        }),
        f.useRegex
          ? field('Flags', input({
              value: f.regexFlags,
              mono: true,
              placeholder: 'i',
              onInput: (value) => (f.regexFlags = value.replace(/[^gimsuy]/g, '')),
            }))
          : null,
        field('Does not contain', input({
          value: f.contentExcludes,
          placeholder: 'skip anything mentioning this',
          onInput: (value) => {
            f.contentExcludes = value;
            stale();
          },
        })),
        pair(
          field('Min length', input({
            type: 'number',
            value: f.minLength ?? '',
            min: 0,
            placeholder: 'any',
            onInput: (value) => {
              f.minLength = value === '' ? null : Number(value);
              stale();
            },
          })),
          field('Max length', input({
            type: 'number',
            value: f.maxLength ?? '',
            min: 0,
            placeholder: 'any',
            onInput: (value) => {
              f.maxLength = value === '' ? null : Number(value);
              stale();
            },
          }))
        ),
        divider()
      );

      const chips = h('div.chips');
      for (const option of HAS) {
        const on = f.has.includes(option.value);
        chips.append(
          h('button.chip', {
            type: 'button',
            class: on ? 'is-on' : '',
            'aria-pressed': String(on),
            text: option.label,
            onClick: () => {
              f.has = on ? f.has.filter((value) => value !== option.value) : [...f.has, option.value];
              stale();
              render();
            },
          })
        );
      }

      add(
        box,
        h2('What it carries'),
        field('Must include', chips, 'Leave all off to ignore what a message carries.'),
        pair(
          field('Attachments', select(
            [
              { value: 'any', label: 'Either way' },
              { value: 'only', label: 'Only with files' },
              { value: 'none', label: 'Only without files' },
            ],
            f.attachmentMode,
            (value) => {
              f.attachmentMode = value;
              stale();
              render();
            },
            { small: true }
          )),
          field('Embeds', select(
            [
              { value: 'any', label: 'Either way' },
              { value: 'only', label: 'Only with embeds' },
              { value: 'none', label: 'Only without embeds' },
            ],
            f.embedMode,
            (value) => {
              f.embedMode = value;
              stale();
              render();
            },
            { small: true }
          ))
        ),
        divider(),
        h2('Exact window'),
        pair(
          field('Sent after', input({
            type: 'date',
            value: f.afterDate,
            onInput: (value) => {
              f.afterDate = value;
              stale();
            },
          })),
          field('Sent before', input({
            type: 'date',
            value: f.beforeDate,
            onInput: (value) => {
              f.beforeDate = value;
              stale();
            },
          }))
        ),
        pair(
          field('After message ID', input({
            value: f.afterId,
            mono: true,
            placeholder: 'optional',
            onInput: (value) => {
              f.afterId = value.replace(/\D/g, '');
              stale();
            },
          })),
          field('Before message ID', input({
            value: f.beforeId,
            mono: true,
            placeholder: 'optional',
            onInput: (value) => {
              f.beforeId = value.replace(/\D/g, '');
              stale();
            },
          }))
        ),
        hint('Message IDs win over dates when both are set.'),
        divider(),
        h2('How it runs'),
        pair(
          field('Work through', select(
            [
              { value: 'newest', label: 'Newest first' },
              { value: 'oldest', label: 'Oldest first' },
            ],
            f.order,
            (value) => {
              f.order = value;
              stale();
              render();
            },
            { small: true }
          )),
          field('Stop after', input({
            type: 'number',
            min: 0,
            value: config.limit || '',
            placeholder: 'no limit',
            onInput: (value) => {
              config.limit = Number(value) || 0;
              stale();
            },
          }))
        ),
        field('Strategy', select(
          [
            { value: 'auto', label: 'Search index', sub: 'Fast' },
            { value: 'scan', label: 'Walk history', sub: 'Thorough, slow' },
          ],
          config.scopeKind === 'guild' ? 'auto' : config.strategy,
          (value) => {
            config.strategy = value;
            render();
          },
          { small: true, disabled: config.scopeKind === 'guild' }
        ), config.scopeKind === 'guild'
          ? 'Server-wide runs always use the search index.'
          : 'Walking history reads every message in order — use it when search misses things.'),
        divider(),
        toggle({
          title: 'Include pinned messages',
          desc: 'Pinned messages are left alone unless you turn this on.',
          checked: f.includePinned,
          onChange: (checked) => {
            f.includePinned = checked;
            stale();
            render();
          },
        }),
        toggle({
          title: 'Include system messages',
          desc: 'Joins, calls and renames. Discord refuses to delete most of these.',
          checked: f.includeSystem,
          onChange: (checked) => {
            f.includeSystem = checked;
            stale();
            render();
          },
        })
      );

      return box;
    }

    // ---- the sentence at the foot -----------------------------------------

    function recapLine() {
      const f = config.filters;
      const what = WHAT.find((option) => option.id === whatId());
      const when = WHEN.find((option) => option.id === whenId());

      const whatPhrase = what ? what.phrase : 'messages matching your filters';
      const whenPhrase = when ? when.phrase : ' in the window you set';
      const whoPhrase =
        f.authorMode === 'me'
          ? ' you sent'
          : f.authorMode === 'anyone'
            ? ' from anyone'
            : ` from ${plural(f.authorIds.length, 'person', 'people')}`;
      const where = config.scopeLabel || 'the target you pick';

      return add(
        h('div.recap'),
        add(h('span.recap__icon'), icon(config.dryRun ? 'eye' : 'warn', 16)),
        add(
          h('div'),
          h('span', { text: config.dryRun ? 'List ' : 'Delete ' }),
          h('strong', { text: whatPhrase }),
          h('span', { text: whoPhrase }),
          h('span', { text: whenPhrase }),
          h('span', { text: ' in ' }),
          h('strong', { text: where }),
          h('span', {
            text: config.dryRun
              ? '. Preview only — nothing is deleted.'
              : config.limit
                ? `. Stops after ${num(config.limit)}.`
                : '. This cannot be undone.',
          })
        )
      );
    }

    // ---- actions -----------------------------------------------------------

    async function count() {
      counting = true;
      render();
      try {
        preview = await call('estimate', { scope: scopeOf(), filters: config.filters });
        if (preview.pending) toast('Index warming up', { text: 'Discord is still indexing this server. Try again shortly.', kind: 'warn' });
      } catch (error) {
        preview = null;
        toast('Could not count matches', { text: explain(error.message), kind: 'error' });
      } finally {
        counting = false;
        render();
      }
    }

    async function start() {
      const estimated = preview?.total;
      await runJob(
        'delete-messages',
        {
          scope: scopeOf(),
          filters: config.filters,
          strategy: config.scopeKind === 'guild' ? 'auto' : config.strategy,
          limit: config.limit,
          dryRun: config.dryRun,
          scopeLabel: config.scopeLabel,
        },
        config.dryRun
          ? null
          : {
              title: `Delete messages in ${config.scopeLabel || 'this scope'}?`,
              message: `Deleted messages cannot be recovered.${
                estimated != null ? ` Discord reports about ${num(estimated)} matching.` : ''
              }${config.limit ? ` This run stops after ${num(config.limit)}.` : ' No limit is set.'}`,
              confirmLabel: 'Delete them',
              requirePhrase: phraseFor(estimated ?? 999, 'delete'),
            }
      );
    }

    // ---- render ------------------------------------------------------------

    function render() {
      const job = state.jobs.active?.type === 'delete-messages' ? state.jobs.active : null;
      const last = state.jobs.history.find((entry) => entry.type === 'delete-messages');
      clear(content);
      if (actionSlot) clear(actionSlot);

      shell.setHead({ sub: 'Delete your own messages.' });

      if (job) {
        content.append(
          progressCard(job, {
            onStop: () => call('cancelJob').catch(() => {}),
            onPause: () => call('pauseJob', { paused: job.status !== 'paused' }).catch(() => {}),
          }),
          h('div.gap'),
          stats(
            stat(job.dryRun ? 'Matched' : 'Deleted', num(job.ok), 'positive'),
            stat('Skipped', num(job.skipped)),
            stat('Failed', num(job.failed), job.failed ? 'danger' : '')
          ),
          h2('Log'),
          logBlock(job)
        );
        return;
      }

      if (preview) {
        content.append(
          stats(
            stat('Matches', num(preview.total ?? 0), preview.total ? 'warning' : 'positive'),
            stat('Limit', config.limit ? num(config.limit) : 'None')
          ),
          hint('Counted from Discord’s search index, so it can lag slightly. Local filters (regex, exclusions, length) narrow it further at run time.')
        );
        if (preview.sample?.length) {
          content.append(h2('Sample'));
          for (const message of preview.sample) {
            content.append(
              add(h('div.quote'),
                add(h('div.quote__top'),
                  h('span.quote__who', { text: message.author?.username ?? 'unknown' }),
                  h('span.quote__when', { text: dateOnly(Date.parse(message.timestamp)) })),
                h('div.quote__body', { text: message.content || `(${plural(message.attachments?.length ?? 0, 'attachment')})` }))
            );
          }
        }
        content.append(divider());
      } else if (last) {
        content.append(
          stats(
            stat(last.dryRun ? 'Matched' : 'Deleted', num(last.ok), 'positive'),
            stat('Failed', num(last.failed), last.failed ? 'danger' : '')
          ),
          divider()
        );
      }

      content.append(
        step({ n: 1, title: 'Where to look', children: whereStep() }),
        step({ n: 2, title: 'What to delete', waiting: !ready(), children: whatStep() }),
        step({ n: 3, title: 'How far back', waiting: !ready(), children: whenStep() }),
        fold({
          title: 'Fine tuning',
          count: tunedCount(),
          open: tuning,
          onToggle: () => {
            tuning = !tuning;
            render();
          },
          body: tuningBody,
        })
      );

      add(actionSlot,
        recapLine(),
        h('div.gap'),
        add(h('div', { style: { display: 'flex', gap: '8px' } }),
          h('button.btn.btn--soft', {
            type: 'button',
            title: config.dryRun ? 'Preview is on — nothing is deleted' : 'Preview is off — this deletes',
            'aria-pressed': String(config.dryRun),
            onClick: () => {
              config.dryRun = !config.dryRun;
              render();
            },
          }, icon('eye', 15), config.dryRun ? 'Preview' : 'Live'),
          h('button.btn.btn--soft', {
            type: 'button',
            style: { flex: '1' },
            disabled: !ready() || counting,
            onClick: count,
          }, counting ? 'Counting' : 'Count'),
          h('button', {
            type: 'button',
            class: `btn ${config.dryRun ? 'btn--primary' : 'btn--danger'}`,
            style: { flex: '1' },
            disabled: !ready(),
            onClick: start,
          }, icon(config.dryRun ? 'eye' : 'trash', 15), config.dryRun ? 'List' : 'Delete')));
    }

    render();
    const off = on('jobs', render);
    return () => off();
  },
};

export function logBlock(job) {
  return add(
    h('div.block'),
    ...(job.log.length
      ? job.log.slice(-90).map((line) =>
          add(h('div.logline', { dataset: { level: line.level } }),
            h('span.logline__t', { text: clock(line.t) }),
            h('span.logline__m', { text: line.text })))
      : [h('div', { text: 'Nothing logged yet.' })])
  );
}
