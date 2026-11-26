// Direct messages — clear what you said, or close the conversation.
//
// "Wipe my messages to this person" is one intent, not a filter-building
// exercise, so this screen is built around it: pick faces, pick two plain
// presets, read back what will happen in a sentence, then go. The full filter
// builder still exists on the Messages page for anything more surgical.

import { h, add, icon, clear } from '../../lib/dom.js';
import { call } from '../../lib/bridge.js';
import { state, loadDms, invalidate, on } from '../../lib/store.js';
import { row, avatar, stats, stat, toast, h2, hint, divider } from '../ui.js';
import { createPicker } from '../list.js';
import { runJob, phraseFor } from '../../lib/run.js';
import { progressCard } from '../app.js';
import { userAvatar, groupIcon, ago, plural, num, explain } from '../../lib/format.js';

const GROUP = 3;

export const channelLabel = (channel) => {
  if (channel.type === GROUP) {
    return channel.name || channel.recipients.map((u) => u.name).join(', ') || 'Group';
  }
  return channel.recipients[0]?.name || 'Unknown user';
};

const channelIcon = (channel) =>
  channel.type === GROUP
    ? groupIcon(channel.id, channel.icon)
    : userAvatar(channel.recipients[0]?.id, channel.recipients[0]?.avatar);

/** What to clear. Each preset is a small patch over the base filter. */
const WHAT = [
  { id: 'all', label: 'Everything I sent', glyph: 'dms', phrase: 'every message you sent', filters: {} },
  { id: 'text', label: 'Text only', glyph: 'text', phrase: 'your text messages', filters: { attachmentMode: 'none' } },
  { id: 'files', label: 'Files & images', glyph: 'download', phrase: 'the files and images you sent', filters: { attachmentMode: 'only' } },
  { id: 'links', label: 'Links', glyph: 'link', phrase: 'the links you sent', filters: { has: ['link'] } },
];

/** How far back. Days are turned into a before-date at run time. */
const WHEN = [
  { id: 'any', label: 'Any time', phrase: '', days: 0 },
  { id: 'd30', label: 'Older than 30 days', phrase: ' older than 30 days', days: 30 },
  { id: 'm6', label: 'Older than 6 months', phrase: ' older than 6 months', days: 182 },
  { id: 'y1', label: 'Older than a year', phrase: ' older than a year', days: 365 },
];

const isoDaysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

function buildFilters(whatId, whenId) {
  const what = WHAT.find((w) => w.id === whatId) ?? WHAT[0];
  const when = WHEN.find((w) => w.id === whenId) ?? WHEN[0];
  return {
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
    beforeDate: when.days ? isoDaysAgo(when.days) : '',
    afterId: '',
    beforeId: '',
    includePinned: state.settings.skipPinned === false,
    includeSystem: false,
    order: 'newest',
    ...what.filters,
  };
}

export default {
  id: 'conversations',
  tagline: 'Clear your direct messages.',

  mount(shell) {
    const { ctx } = shell;
    let what = 'all';
    let when = 'any';
    let counted = null;
    let counting = false;

    const picker = createPicker(shell, {
      key: 'dms',
      searchPlaceholder: 'Search by name',
      emptyGlyph: 'dms',
      emptyTitle: 'No open conversations',
      emptyText: 'Closed direct messages reopen on their own the next time someone writes.',

      async load({ force }) {
        if (force) invalidate('dms');
        return await loadDms({ force });
      },

      tabs: [
        { value: 'all', label: 'All', test: () => true, count: (i) => i.length },
        { value: 'direct', label: 'Direct', test: (c) => c.type !== GROUP, count: (i) => i.filter((c) => c.type !== GROUP).length },
        { value: 'groups', label: 'Groups', test: (c) => c.type === GROUP, count: (i) => i.filter((c) => c.type === GROUP).length },
      ],

      searchText: (c) => `${channelLabel(c)} ${c.recipients.map((u) => u.username).join(' ')}`,

      tagline: () => 'Clear your direct messages.',

      stats: (api, { picked }) => {
        const groups = api.items.filter((c) => c.type === GROUP).length;
        return stats(
          stat('Conversations', num(api.items.length)),
          stat('Selected', num(picked), picked ? 'accent' : ''),
          stat('Groups', num(groups))
        );
      },

      /** Faces, not a dropdown. */
      list(rows, api) {
        const grid = h('div.rows');
        for (const channel of rows) {
          const isOn = api.selected.has(channel.id);
          const isGroup = channel.type === GROUP;
          grid.append(
            row({
              state: isOn,
              selected: isOn,
              media: avatar(channelIcon(channel), channelLabel(channel), { round: !isGroup, size: 'lg' }),
              name: channelLabel(channel),
              sub: isGroup
                ? `${num(channel.recipients.length + 1)} people · ${channel.lastMessageAt ? ago(channel.lastMessageAt) : 'quiet'}`
                : channel.lastMessageAt
                  ? ago(channel.lastMessageAt)
                  : 'No messages yet',
              onClick: () => {
                counted = null;
                api.toggle(channel.id);
              },
            })
          );
        }
        return grid;
      },

      /** The presets, shown the moment somebody is picked. */
      beforeList: (api, { picked }) => {
        if (!picked) return hint('Pick one or more conversations. You can clear several at once.');

        const chosen = api.chosen();
        const job = state.jobs.active?.type === 'delete-messages' ? state.jobs.active : null;

        const box = add(h('div'), h2('What to clear'));

        box.append(
          add(h('div.chips'),
            ...WHAT.map((option) =>
              add(h('button.chip', {
                type: 'button',
                class: option.id === what ? 'is-on' : '',
                'aria-pressed': String(option.id === what),
                onClick: () => {
                  what = option.id;
                  counted = null;
                  api.render();
                },
              }),
                h('span.chip__icon', null, icon(option.glyph, 15)),
                h('span', { text: option.label })))),
          h('div', { style: { height: '10px' } }),
          add(h('div.chips'),
            ...WHEN.map((option) =>
              h('button.chip', {
                type: 'button',
                class: option.id === when ? 'is-on' : '',
                'aria-pressed': String(option.id === when),
                text: option.label,
                onClick: () => {
                  when = option.id;
                  counted = null;
                  api.render();
                },
              }))),
        );

        if (job) box.append(h('div.gap'), progressCard(job, { onStop: () => call('cancelJob').catch(() => {}) }));
        box.append(divider());
        return box;
      },

      foot: (api, { picked }) => {
        if (!picked) {
          return h('button.btn.btn--danger.btn--block', { type: 'button', disabled: true }, 'Select conversations first');
        }
        const chosen = api.chosen();
        const busy = Boolean(state.jobs.active);
        return add(h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }),
          recapLine(chosen),
          h('div.hint', { text: countLine() }),
          add(h('div', { style: { display: 'flex', gap: '8px' } }),
            h('button.btn.btn--soft', {
              type: 'button',
              style: { flex: '1' },
              disabled: busy,
              title: 'Hide these from your DM list',
              onClick: () => closeThem(api),
            }, 'Close'),
            h('button.btn.btn--soft', {
              type: 'button',
              style: { flex: '1' },
              disabled: busy || counting,
              onClick: () => count(api),
            }, icon('eye', 15), counting ? 'Counting' : 'Count'),
            h('button.btn.btn--danger', {
              type: 'button',
              style: { flex: '1.2' },
              disabled: busy,
              onClick: () => wipe(api),
            }, icon('trash', 15), 'Delete')));
      },
    });

    /** One sentence that says exactly what the chips add up to. */
    function recapLine(chosen) {
      const whatOption = WHAT.find((w) => w.id === what) ?? WHAT[0];
      const whenOption = WHEN.find((w) => w.id === when) ?? WHEN[0];
      const who =
        chosen.length === 1
          ? channelLabel(chosen[0])
          : `${plural(chosen.length, 'conversation')}`;

      const line = add(h('div'),
        h('span', { text: 'Delete ' }),
        h('strong', { text: whatOption.phrase }),
        h('span', { text: whenOption.phrase }),
        h('span', { text: ' in ' }),
        h('strong', { text: who }),
        h('span', { text: '. Nothing anyone else wrote is touched.' }));

      return add(h('div.recap'), add(h('span.recap__icon'), icon('info', 17)), line);
    }

    const countLine = () => {
      if (!counted) return 'Count first to see how many messages this matches.';
      return counted.pending
        ? 'Discord is still indexing, so the count may be short.'
        : `Discord reports about ${num(counted.total)} matching ${counted.total === 1 ? 'message' : 'messages'}.`;
    };

    const scopesFor = (chosen) =>
      chosen.map((channel) => ({
        scope: { type: 'channel', guildId: null, channelId: channel.id },
        label: channelLabel(channel),
      }));

    async function count(api) {
      counting = true;
      api.render();
      try {
        counted = await call('estimateMany', {
          scopes: scopesFor(api.chosen()),
          filters: buildFilters(what, when),
        });
      } catch (error) {
        counted = null;
        toast('Could not count', { text: explain(error.message), kind: 'error' });
      } finally {
        counting = false;
        api.render();
      }
    }

    async function wipe(api) {
      const chosen = api.chosen();
      const whatOption = WHAT.find((w) => w.id === what) ?? WHAT[0];
      const whenOption = WHEN.find((w) => w.id === when) ?? WHEN[0];
      const estimated = counted && !counted.pending ? counted.total : null;

      const started = await runJob(
        'delete-messages',
        {
          scopes: scopesFor(chosen),
          filters: buildFilters(what, when),
          strategy: 'auto',
          limit: 0,
          dryRun: false,
          scopeLabel: chosen.length === 1 ? channelLabel(chosen[0]) : `${chosen.length} conversations`,
        },
        {
          title: `Delete ${whatOption.phrase}${whenOption.phrase}?`,
          message: `This removes them from ${
            chosen.length === 1 ? channelLabel(chosen[0]) : plural(chosen.length, 'conversation')
          } for everyone, permanently.${estimated != null ? ` Discord reports about ${num(estimated)} matching.` : ''}`,
          items: chosen.map(channelLabel),
          confirmLabel: 'Delete them',
          requirePhrase: phraseFor(estimated ?? 999, 'delete'),
        }
      );
      if (started) counted = null;
    }

    async function closeThem(api) {
      const chosen = api.chosen();
      const groups = chosen.filter((c) => c.type === GROUP);
      const started = await runJob(
        'close-dms',
        { targets: chosen.map((c) => ({ id: c.id, label: channelLabel(c) })), dryRun: false },
        {
          title: `Close ${plural(chosen.length, 'conversation')}?`,
          message: groups.length
            ? `${plural(groups.length, 'group chat')} will be left for good — you need a new invite to return. Direct messages just leave your list, and the history stays.`
            : 'These leave your direct message list and reopen if anyone writes again. Nothing is deleted.',
          items: chosen.map(channelLabel),
          confirmLabel: 'Close them',
          requirePhrase: groups.length ? phraseFor(chosen.length, 'close') : null,
        }
      );
      if (started) api.clearSelection();
    }

    const off = on('job-finished', (job) => {
      if (job?.type === 'close-dms' && !job.dryRun) picker.refresh();
      if (job?.type === 'delete-messages') {
        counted = null;
        picker.render();
      }
    });
    return () => off();
  },
};
