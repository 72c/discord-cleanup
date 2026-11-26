// Friends — unfriend, block, and clear out pending requests.
//
// Incoming requests get a one-shot bulk clear, which Discord supports natively
// for spam and ignored senders: one request instead of one per person.

import { h, add, icon } from '../../lib/dom.js';
import { call } from '../../lib/bridge.js';
import { state, loadRelationships, invalidate, on } from '../../lib/store.js';
import { row, avatar, badge, stats, stat, notice, toast, confirm } from '../ui.js';
import { createPicker } from '../list.js';
import { runJob, phraseFor } from '../../lib/run.js';
import { userAvatar, num, plural, ago, dateOnly, explain } from '../../lib/format.js';

const TYPE = { FRIEND: 1, BLOCKED: 2, INCOMING: 3, OUTGOING: 4 };

/** What "remove" means per tab, in the user's language. */
const REMOVAL = {
  friend: { verb: 'Remove friend', phrase: 'unfriend', warning: 'They are not notified, but the friendship disappears from both sides.' },
  incoming: { verb: 'Decline', phrase: 'decline', warning: 'The requests are dismissed. They can send another later.' },
  outgoing: { verb: 'Cancel', phrase: 'cancel', warning: 'Your pending requests are withdrawn.' },
  blocked: { verb: 'Unblock', phrase: 'unblock', warning: 'They will be able to message you again.' },
};

export default {
  id: 'friends',
  tagline: 'Prune friends and clear out requests.',

  mount(shell) {
    const picker = createPicker(shell, {
      key: 'friends',
      searchPlaceholder: 'Search by name or username',
      emptyGlyph: 'friends',
      emptyTitle: 'Nobody here',
      emptyText: 'No friends or pending requests in this category.',

      async load({ force }) {
        if (force) invalidate('relationships');
        const list = await loadRelationships({ force });
        return [...list].sort((a, b) => a.user.name.localeCompare(b.user.name));
      },

      tabs: [
        { value: 'friend', label: 'Friends', test: (r) => r.type === TYPE.FRIEND, count: (i) => i.filter((r) => r.type === TYPE.FRIEND).length },
        { value: 'incoming', label: 'Incoming', test: (r) => r.type === TYPE.INCOMING, count: (i) => i.filter((r) => r.type === TYPE.INCOMING).length },
        { value: 'outgoing', label: 'Sent', test: (r) => r.type === TYPE.OUTGOING, count: (i) => i.filter((r) => r.type === TYPE.OUTGOING).length },
        { value: 'blocked', label: 'Blocked', test: (r) => r.type === TYPE.BLOCKED, count: (i) => i.filter((r) => r.type === TYPE.BLOCKED).length },
      ],

      searchText: (r) => `${r.user.name} ${r.user.username} ${r.nickname ?? ''}`,

      tagline: () => 'Prune friends and clear out requests.',

      stats: (api, { picked }) => {
        const friends = api.items.filter((r) => r.type === TYPE.FRIEND).length;
        const spam = api.items.filter((r) => r.type === TYPE.INCOMING && r.isSpam).length;
        const pending = api.items.filter((r) => r.type === TYPE.INCOMING || r.type === TYPE.OUTGOING).length;
        return stats(
          stat('Friends', num(friends)),
          stat('Selected', num(picked), picked ? 'accent' : ''),
          stat(spam ? 'Spam requests' : 'Pending', num(spam || pending), spam ? 'danger' : pending ? 'warn' : '')
        );
      },

      beforeList: (api) => {
        if (api.tab !== 'incoming') return [];
        const spam = api.items.filter((r) => r.type === TYPE.INCOMING && r.isSpam).length;
        if (!spam) return [];
        return add(h('div', { style: { marginBottom: '10px' } }),
          notice(`Discord flagged ${plural(spam, 'request')} as spam. All of them can go in one call.`, {
            kind: 'warn',
            glyph: 'warn',
            action: { label: 'Clear spam', onClick: () => clearSpam(api) },
          }));
      },

      row: (r, api) => {
        const tail = [];
        if (r.mutualGuilds != null) {
          tail.push(badge(r.mutualGuilds === 0 ? 'No mutuals' : `${num(r.mutualGuilds)} mutual`, r.mutualGuilds === 0 ? 'warning' : ''));
        }
        if (r.isSpam) tail.push(badge('Spam', 'danger'));
        else if (r.isStranger) tail.push(badge('Stranger'));
        if (r.isIgnored) tail.push(badge('Ignored'));

        return row({
          state: api.selected.has(r.id),
          selected: api.selected.has(r.id),
          media: avatar(userAvatar(r.user.id, r.user.avatar), r.user.name),
          name: r.nickname ? `${r.user.name} (${r.nickname})` : r.user.name,
          sub: `@${r.user.username} · ${r.type === TYPE.FRIEND ? `friends since ${dateOnly(r.since)}` : ago(r.since)}`,
          tail,
          onClick: () => api.toggle(r.id),
        });
      },

      foot: (api, { picked }) => {
        const kind = tabOf(api.chosen());
        const removal = REMOVAL[kind] ?? REMOVAL.friend;
        const busy = Boolean(state.jobs.active);
        if (!picked) {
          return h('button.btn.btn--danger.btn--block', { type: 'button', disabled: true }, 'Select people first');
        }
        const buttons = [
          h('button.btn.btn--danger', {
            type: 'button',
            style: { flex: '1' },
            disabled: busy,
            onClick: () => act(api, 'remove', removal),
          }, `${removal.verb} ${num(picked)}`),
        ];
        if (kind !== 'blocked') {
          buttons.unshift(
            h('button.btn.btn--soft', {
              type: 'button',
              disabled: busy,
              onClick: () => act(api, 'block', removal),
            }, icon('block', 15), 'Block')
          );
        }
        return h('div', { style: { display: 'flex', gap: '8px' } }, ...buttons);
      },
    });

    async function act(api, action, removal) {
      const targets = api.chosen();
      const started = await runJob(
        'relationships',
        { targets: targets.map((r) => ({ id: r.id, label: `@${r.user.username}` })), action, dryRun: false },
        {
          title:
            action === 'block'
              ? `Block ${plural(targets.length, 'person', 'people')}?`
              : `${removal.verb} — ${plural(targets.length, 'person', 'people')}?`,
          message:
            action === 'block'
              ? 'Blocking also removes any friendship and hides their messages from you.'
              : removal.warning,
          items: targets.map((r) => `@${r.user.username}`),
          confirmLabel: action === 'block' ? 'Block them' : removal.verb,
          requirePhrase: phraseFor(targets.length, action === 'block' ? 'block' : removal.phrase),
        }
      );
      if (started) api.clearSelection();
    }

    async function clearSpam(api) {
      const spam = api.items.filter((r) => r.type === TYPE.INCOMING && r.isSpam);
      if (!spam.length) return void toast('Nothing flagged', { text: 'No incoming request is marked as spam.', kind: 'info' });
      const ok = await confirm({
        title: `Decline ${plural(spam.length, 'spam request')}?`,
        message: 'Discord removes every spam-flagged incoming request in one call. Requests it has not flagged are left alone.',
        items: spam.map((r) => `@${r.user.username}`),
        confirmLabel: 'Decline them',
      });
      if (!ok) return;
      try {
        await call('clearRequests', { filters: [1] });
        toast('Spam requests declined', { text: plural(spam.length, 'request'), kind: 'ok' });
        await picker.refresh();
      } catch (error) {
        toast('Could not clear', { text: explain(error.message), kind: 'error' });
      }
    }

    async function scanMutuals(api) {
      const friends = api.items.filter((r) => r.type === TYPE.FRIEND);
      if (!friends.length) return void toast('No friends to scan', { kind: 'info' });
      await runJob(
        'scan-mutuals',
        { targets: friends.map((r) => ({ id: r.user.id, label: `@${r.user.username}` })) },
        {
          title: 'Scan mutual servers?',
          message: `One request per friend — ${plural(friends.length, 'request')} in total, paced to stay inside Discord's limits. Nothing is changed.`,
          confirmLabel: 'Start scan',
          danger: false,
        }
      );
    }

    const off = on('job-finished', (job) => {
      if (job?.type === 'scan-mutuals') {
        const counts = new Map(job.results.map((r) => [r.id, r.mutualGuilds]));
        for (const r of state.relationships || []) if (counts.has(r.id)) r.mutualGuilds = counts.get(r.id);
        picker.render();
        toast('Mutual servers scanned', { text: `${plural(counts.size, 'friend')} checked.`, kind: 'ok' });
      }
      if (job?.type === 'relationships' && !job.dryRun) picker.refresh();
    });
    return () => off();
  },
};

function tabOf(chosen) {
  const types = new Set(chosen.map((r) => r.type));
  if (types.size !== 1) return 'friend';
  const [type] = types;
  return { [TYPE.FRIEND]: 'friend', [TYPE.INCOMING]: 'incoming', [TYPE.OUTGOING]: 'outgoing', [TYPE.BLOCKED]: 'blocked' }[type];
}
