// Settings — appearance, pacing, safety and the Discord connection.

import { h, add, icon, clear } from '../../lib/dom.js';
import { call } from '../../lib/bridge.js';
import { state, saveSettings, on } from '../../lib/store.js';
import {
  field, input, toggle, slider, select, badge, toast, confirm,
  h2, hint, divider, notice,
} from '../ui.js';
import { HOME, NAME } from '../app.js';
import { explain, plural } from '../../lib/format.js';

const PACING_COPY = {
  cautious: 'Slowest and safest. Use it on an account you cannot afford to lose.',
  balanced: 'Sensible defaults, comfortably inside Discord’s published limits.',
  brisk: 'Faster, closer to the limits. Expect more back-off pauses on long runs.',
  custom: 'Your own timings. Below roughly 200 ms between calls invites rate limiting.',
};

/** Read straight from the manifest so it can never drift. A missing version is
 *  not worth failing a whole settings page over. */
const version = () => {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return '—';
  }
};

export default {
  id: 'settings',
  tagline: 'Pacing, safety and appearance.',

  mount(shell) {
    const { content, scroller } = shell;

    const set = async (patch) => {
      try {
        await saveSettings(patch);
      } catch (error) {
        toast('Could not save', { text: explain(error.message), kind: 'error' });
      }
    };

    function render() {
      const s = state.settings;
      const scroll = scroller?.scrollTop ?? 0;
      clear(content);
      requestAnimationFrame(() => {
        if (scroller) scroller.scrollTop = scroll;
      });

      shell.setHead({ sub: 'Pacing, safety and appearance.' });

      // ---- appearance ----
      content.append(
        h2('Appearance'),
        field('Theme', select(
          [
            { value: 'auto', label: 'System', sub: 'Follows your system setting', glyph: 'refresh' },
            { value: 'light', label: 'Light', glyph: 'sun' },
            { value: 'dark', label: 'Dark', glyph: 'moon' },
          ],
          s.panelTheme ?? 'auto',
          (value) => set({ panelTheme: value }).then(render),
          { glyph: s.panelTheme === 'dark' ? 'moon' : s.panelTheme === 'light' ? 'sun' : 'refresh' }
        ), 'System switches between light and dark with your operating system.'),
        divider()
      );

      // ---- pacing ----
      content.append(
        h2('Pacing'),
        field('Preset', select(
          [
            { value: 'cautious', label: 'Cautious', sub: 'Slowest, safest', glyph: 'lock' },
            { value: 'balanced', label: 'Balanced', sub: 'The default', glyph: 'ok' },
            { value: 'brisk', label: 'Brisk', sub: 'Faster, closer to the limits', glyph: 'play' },
            { value: 'custom', label: 'Custom', sub: 'Whatever the sliders say', glyph: 'settings' },
          ],
          s.pacing ?? 'balanced',
          (value) => set({ pacing: value }).then(render),
          { glyph: 'activity' }
        ), PACING_COPY[s.pacing ?? 'balanced']),
        field('Minimum gap between API calls', slider({
          min: 100, max: 2000, step: 50, value: s.minGap ?? 400,
          format: (v) => `${v} ms`,
          onChange: (v) => set({ minGap: v }).then(render),
        })),
        field('Delay between server and friend actions', slider({
          min: 200, max: 5000, step: 100, value: s.actionDelay ?? 1000,
          format: (v) => `${(v / 1000).toFixed(1)} s`,
          onChange: (v) => set({ actionDelay: v }).then(render),
        })),
        field('Delay between message deletions', slider({
          min: 200, max: 5000, step: 100, value: s.deleteDelay ?? 1200,
          format: (v) => `${(v / 1000).toFixed(1)} s`,
          onChange: (v) => set({ deleteDelay: v }).then(render),
        }), 'Discord is strict here. Under a second on a long run means near-constant back-off.'),
        field('Random jitter', slider({
          min: 0, max: 1500, step: 50, value: s.jitter ?? 300,
          format: (v) => `0–${v} ms`,
          onChange: (v) => set({ jitter: v }).then(render),
        }), 'Added to each delay so requests do not arrive on a metronome.'),
        field('Retries per request', slider({
          min: 0, max: 10, step: 1, value: s.maxRetries ?? 5,
          format: (v) => plural(v, 'retry', 'retries'),
          onChange: (v) => set({ maxRetries: v }).then(render),
        })),
        divider()
      );

      // ---- safety ----
      content.append(h2('Safety'));
      for (const item of [
        {
          title: 'Preview message runs first',
          desc: 'The message tool starts in preview mode every time, so a filter is always checked before it deletes.',
          key: 'defaultDryRun',
          on: s.defaultDryRun !== false,
        },
        {
          title: 'Protect servers you own',
          desc: 'Servers you own cannot be selected for leaving.',
          key: 'protectOwned',
          on: s.protectOwned !== false,
          rerender: true,
        },
        {
          title: 'Skip pinned messages',
          desc: 'The message tool starts with pinned messages excluded.',
          key: 'skipPinned',
          on: s.skipPinned !== false,
        },
      ]) {
        content.append(
          toggle({
            title: item.title,
            desc: item.desc,
            checked: item.on,
            onChange: (checked) => {
              const p = set({ [item.key]: checked });
              if (item.rerender) p.then(render);
            },
          }),
          h('div.gap')
        );
      }

      content.append(
        field('Type-to-confirm above', input({
          type: 'number',
          min: 0,
          value: s.confirmThreshold ?? 10,
          onInput: (value) => set({ confirmThreshold: Number(value) || 0 }),
        }), 'Bulk actions past this many items make you type a word before they run. Set 0 to always ask.'),
        divider()
      );

      // ---- locked servers ----
      const locked = s.lockedGuilds?.length ?? 0;
      content.append(
        h2('Locked servers'),
        locked
          ? add(h('div'),
              notice(`${plural(locked, 'server is', 'servers are')} locked and cannot be selected for leaving.`, { glyph: 'lock' }),
              h('div.gap'),
              h('button.btn.btn--secondary', {
                type: 'button',
                onClick: async () => {
                  await set({ lockedGuilds: [] });
                  render();
                  toast('Servers unlocked', { kind: 'ok' });
                },
              }, icon('unlock', 16), 'Unlock all'))
          : hint('Nothing is locked. Use the lock button on any server row to keep it out of bulk selection.'),
        divider()
      );

      // ---- connection ----
      content.append(
        h2('Connection'),
        add(h('div.card'),
          add(h('div.inline'),
            h(`span.dot.${state.connected ? 'dot--on' : 'dot--off'}`),
            add(h('div', { style: { flex: '1', minWidth: '0' } }),
              h('div.row__name', { text: state.connected ? `Connected as ${state.user?.name ?? ''}` : 'Not connected' }),
              h('div.row__sub', {
                text: state.connected
                  ? 'The session token is held in memory only and cleared when the browser closes.'
                  : 'Reload Discord and let it finish loading.',
              })),
            state.connected ? badge('Session only', 'positive') : null)),
        h('div.gap'),
        h('button.btn.btn--secondary', {
          type: 'button',
          onClick: async () => {
            if (!(await confirm({
              title: 'Forget the session?',
              message: `${NAME} drops the token it picked up. Reload Discord to reconnect.`,
              confirmLabel: 'Forget it',
              danger: false,
            }))) return;
            await call('disconnect').catch(() => {});
            state.connected = false;
            render();
            toast('Session forgotten', { kind: 'ok' });
          },
        }, 'Forget session'),
        divider()
      );

      // ---- reset ----
      content.append(
        h2('Reset'),
        h('button.btn.btn--outline-danger', {
          type: 'button',
          onClick: async () => {
            if (!(await confirm({
              title: 'Reset every setting?',
              message: 'Appearance, pacing, safety and locked servers all go back to their defaults.',
              confirmLabel: 'Reset everything',
            }))) return;
            state.settings = await call('resetSettings');
            render();
            toast('Settings reset', { kind: 'ok' });
          },
        }, 'Restore defaults'),
        h('div.gap'),
        notice(
          `${NAME} automates a normal user account, which Discord’s terms do not allow. Keep runs modest, leave the pacing alone unless you have a reason, and understand the risk before starting a large job.`,
          { kind: 'danger', glyph: 'warn' }
        ),

        divider(),
        h2('About'),
        add(h('div.card'),
          add(h('div.inline'),
            add(h('span.avatar.avatar--square.avatar--brand'), icon('mark', 18)),
            add(h('div', { style: { flex: '1', minWidth: '0' } }),
              h('div.row__name', { text: NAME }),
              h('div.row__sub', { text: `Version ${version()}` })),
            h('a.btn.btn--secondary', {
              href: HOME,
              target: '_blank',
              rel: 'noopener noreferrer',
              style: { textDecoration: 'none' },
            }, icon('link', 16), 'evade.tax')))
      );
    }

    render();
    return on('connection', render);
  },
};
