// Activity — the running job, everything that ran before it, and the logs.

import { h, add, icon, clear } from '../../lib/dom.js';
import { call } from '../../lib/bridge.js';
import { state, on } from '../../lib/store.js';
import { row, badge, stats, stat, empty, toast, h2, hint, divider } from '../ui.js';
import { progressCard } from '../app.js';
import { logBlock } from './messages.js';
import { num, plural, ago, duration, explain, csv, download } from '../../lib/format.js';

const GLYPH = {
  'leave-guilds': 'servers',
  relationships: 'friends',
  'close-dms': 'dms',
  'delete-messages': 'messages',
  'scan-mutuals': 'eye',
};

const KIND = { done: 'positive', error: 'danger', cancelled: 'warning', interrupted: 'warning' };

export default {
  id: 'activity',
  tagline: 'Runs, progress and logs.',

  mount(shell) {
    const { content } = shell;
    let openId = null;

    function render() {
      const { active, history } = state.jobs;
      clear(content);

      shell.setHead({ sub: active ? 'A job is running now.' : `${plural(history.length, 'previous run')}.` });

      if (history.length || active) {
        content.append(
          h('div.inline', { style: { marginBottom: '16px' } },
            h('button.btn.btn--sm.btn--secondary', {
              type: 'button',
              onClick: () => {
                const all = [active, ...history].filter(Boolean);
                download('discord-cleanup-activity.json', JSON.stringify(all, null, 2), 'application/json');
              },
            }, icon('download', 14), 'Export every run'))
        );
      }

      if (active) {
        content.append(
          h2('Running now'),
          progressCard(active, {
            onStop: () => call('cancelJob').catch(report),
            onPause: () => call('pauseJob', { paused: active.status !== 'paused' }).catch(report),
          }),
          h('div.gap'),
          stats(
            stat(active.dryRun ? 'Matched' : 'Succeeded', num(active.ok), 'positive'),
            stat('Failed', num(active.failed), active.failed ? 'danger' : ''),
            stat('Skipped', num(active.skipped))
          ),
          logBlock(active)
        );
      }

      if (!active && !history.length) {
        return void content.append(
          empty({
            glyph: 'activity',
            title: 'No activity yet',
            text: 'Runs appear here as they happen, with a full log you can export afterwards.',
          })
        );
      }

      if (history.length) {
        if (active) content.append(divider());
        content.append(h2('History'));
        const list = h('div.rows');
        for (const job of history) {
          const isOpen = openId === job.id;
          list.append(
            row({
              media: add(h('span.avatar.avatar--square'), icon(GLYPH[job.type] || 'activity', 16)),
              name: job.title + (job.dryRun ? ' · preview' : ''),
              sub: `${ago(job.startedAt)} · ${duration((job.endedAt ?? Date.now()) - job.startedAt)} · ${job.ok} succeeded${job.failed ? `, ${job.failed} failed` : ''}`,
              tail: [
                badge(job.status, KIND[job.status] || ''),
                job.results?.length
                  ? h('button.iconbtn', {
                      type: 'button',
                      title: 'Export as CSV',
                      onClick: (event) => {
                        event.stopPropagation();
                        download(`discord-cleanup-${job.type}-${job.id}.csv`, csv(job.results), 'text/csv');
                      },
                    }, icon('download', 16))
                  : null,
                h('button.iconbtn', {
                  type: 'button',
                  title: 'Dismiss',
                  onClick: (event) => {
                    event.stopPropagation();
                    call('dismissJob', { id: job.id }).catch(report);
                  },
                }, icon('close', 16)),
              ].filter(Boolean),
              chevron: isOpen,
              onClick: () => {
                openId = isOpen ? null : job.id;
                render();
              },
            })
          );
          if (isOpen) {
            list.append(
              add(h('div', { style: { padding: '16px' } }),
                stats(
                  stat(job.dryRun ? 'Matched' : 'Succeeded', num(job.ok), 'positive'),
                  stat('Failed', num(job.failed), job.failed ? 'danger' : ''),
                  stat('Skipped', num(job.skipped)),
                  stat('Processed', job.total == null ? num(job.done) : `${num(job.done)}/${num(job.total)}`)
                ),
                job.error ? hint(explain(job.error)) : null,
                logBlock(job))
            );
          }
        }
        content.append(list);
      }
    }

    render();
    return on('jobs', render);
  },
};

const report = (error) => toast('Action failed', { text: explain(error.message), kind: 'error' });
