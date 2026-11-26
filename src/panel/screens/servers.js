// Servers — bulk leave.
//
// The landing screen, and the one the whole popup is shaped around: two stat
// cards, a search, the select/lock strip, the list grouped into your own
// sidebar folders, and one red button.

import { h, add, icon } from '../../lib/dom.js';
import { call } from '../../lib/bridge.js';
import { state, loadGuilds, invalidate, on } from '../../lib/store.js';
import { row, avatar, badge, stats, stat } from '../ui.js';
import { createPicker } from '../list.js';
import { runJob, phraseFor } from '../../lib/run.js';
import { guildIcon, num, plural } from '../../lib/format.js';

export default {
  id: 'servers',
  tagline: 'Bulk leave Discord servers.',

  mount(shell) {
    let folders = [];
    const collapsed = new Set();

    const picker = createPicker(shell, {
      key: 'guilds',
      lockKey: 'lockedGuilds',
      searchPlaceholder: 'Search servers or folders...',
      emptyGlyph: 'servers',
      emptyTitle: 'No servers',
      emptyText: 'This account is not in any servers.',
      tagline: () => 'Bulk leave Discord servers.',

      async load({ force }) {
        if (force) invalidate('guilds');
        const [guilds, sidebar] = await Promise.all([
          loadGuilds({ force }),
          call('guildFolders').catch(() => ({ folders: [], order: [] })),
        ]);
        folders = sidebar.folders ?? [];
        return orderGuilds(guilds, sidebar.order ?? []);
      },

      searchText: (guild) => `${guild.name} ${guild.id}`,
      lockedReason: (guild) => (guild.owner && state.settings.protectOwned !== false ? 'You own this server' : null),

      stats: (api, { picked }) =>
        stats(
          stat('Total servers', num(api.items.length)),
          stat('Selected', num(picked), picked ? 'accent' : '')
        ),

      /** Folders first, in sidebar order, then everything loose. */
      list(rows, api) {
        const list = h('div.rows');
        const byId = new Map(rows.map((guild) => [guild.id, guild]));
        const placed = new Set();

        for (const folder of folders) {
          const members = folder.guildIds.map((id) => byId.get(id)).filter(Boolean);
          if (!members.length) continue;
          for (const guild of members) placed.add(guild.id);

          const isOpen = !collapsed.has(folder.id);
          const free = members.filter((guild) => !api.isLocked(guild));
          const lockedCount = members.length - free.length;
          const allOn = free.length > 0 && free.every((guild) => api.selected.has(guild.id));
          const someOn = !allOn && free.some((guild) => api.selected.has(guild.id));

          list.append(
            row({
              state: allOn ? true : someOn ? 'mixed' : false,
              media: avatar(null, folder.name || 'Folder', { tint: true }),
              // Discord folders are often unnamed; calling one "Folder folder"
              // helps nobody, so an unnamed one is named by what is in it.
              name: folder.name
                ? add(h('span'), h('span', { text: folder.name }), h('em', { text: ' folder' }))
                : h('span', { text: 'Folder' }),
              sub: folder.name
                ? `${plural(members.length, 'server')}${lockedCount ? ` · ${lockedCount} locked` : ''}`
                : members.slice(0, 3).map((g) => g.name).join(', ') +
                  (members.length > 3 ? ` +${members.length - 3} more` : ''),
              onClick: () => {
                for (const guild of free) {
                  if (allOn) api.selected.delete(guild.id);
                  else api.selected.add(guild.id);
                }
                api.render();
              },
              tail: [
                lockedCount ? h('span.row__lock', { style: { opacity: '1' } }, icon('lock', 14)) : null,
                h('button.iconbtn', {
                  type: 'button',
                  title: isOpen ? 'Collapse' : 'Expand',
                  'aria-expanded': String(isOpen),
                  onClick: (event) => {
                    event.stopPropagation();
                    if (isOpen) collapsed.add(folder.id);
                    else collapsed.delete(folder.id);
                    api.render();
                  },
                }, h(`span.row__chev${isOpen ? '.is-open' : ''}`, null, icon('chevron', 15))),
              ].filter(Boolean),
            })
          );

          if (isOpen) for (const guild of members) list.append(guildRow(guild, api, true));
        }

        for (const guild of rows) {
          if (!placed.has(guild.id)) list.append(guildRow(guild, api, false));
        }
        return list;
      },

      row: (guild, api) => guildRow(guild, api, false),

      foot: (api, { picked }) =>
        h('button.btn.btn--danger.btn--block', {
          type: 'button',
          disabled: !picked || Boolean(state.jobs.active),
          onClick: () => leave(api),
        }, icon('leave', 16), picked ? `Leave ${plural(picked, 'server')}` : 'Leave servers'),
    });

    function guildRow(guild, api, nested) {
      const owned = guild.owner && state.settings.protectOwned !== false;
      const locked = api.isLocked(guild);
      return row({
        state: locked ? 'locked' : api.selected.has(guild.id),
        selected: api.selected.has(guild.id),
        locked,
        nested,
        media: avatar(guildIcon(guild.id, guild.icon), guild.name),
        name: guild.name,
        sub: guild.members ? `${num(guild.members)} members` : null,
        title: owned ? 'You own this server' : locked ? 'Locked' : '',
        tail: [
          guild.owner ? badge('Owner', 'owner') : null,
          owned
            ? null
            : h('button.iconbtn.row__lock', {
                type: 'button',
                title: locked ? 'Unlock' : 'Lock so it cannot be selected',
                onClick: (event) => {
                  event.stopPropagation();
                  api.toggleLock(guild.id);
                },
              }, icon(locked ? 'lock' : 'unlock', 15)),
        ].filter(Boolean),
        onClick: owned ? undefined : () => api.toggle(guild.id),
      });
    }

    async function leave(api) {
      const targets = api.chosen();
      const started = await runJob(
        'leave-guilds',
        { targets: targets.map((guild) => ({ id: guild.id, label: guild.name })), dryRun: false },
        {
          title: `Leave ${plural(targets.length, 'server')}?`,
          message: 'You lose access immediately. Rejoining needs a fresh invite, and roles and history do not come back.',
          items: targets.map((guild) => guild.name),
          confirmLabel: 'Leave them',
          requirePhrase: phraseFor(targets.length, 'leave'),
        }
      );
      if (started) api.clearSelection();
    }

    const off = on('job-finished', (job) => {
      if (job?.type === 'leave-guilds' && !job.dryRun) picker.refresh();
    });
    return () => off();
  },
};

/**
 * Sorts guilds into the account's own sidebar order.
 *
 * `guild_folders` doubles as the ordering: entries with no id and a single
 * guild are that guild's position rather than a real folder, so the flattened
 * id list is exactly what the client shows, top to bottom.
 */
function orderGuilds(guilds, order) {
  if (!order.length) return [...guilds].sort((a, b) => a.name.localeCompare(b.name));
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...guilds].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
    return ra === rb ? a.name.localeCompare(b.name) : ra - rb;
  });
}
