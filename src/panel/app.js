// The popup.
//
// Its own little window, opened from the toolbar button — nothing is injected
// into Discord. A plain page: a header with the connection state, one row of
// tabs, a scrolling screen, and the screen's action buttons pinned at the foot.

import { h, clear, add, icon } from '../lib/dom.js';
import { call, connectLive } from '../lib/bridge.js';
import { state, on, emit, loadGuilds, loadRelationships, loadDms } from '../lib/store.js';
import { registerNotify } from '../lib/notify.js';
import { setStage, toast, confirm } from './ui.js';
import { explain } from '../lib/format.js';

import servers from './screens/servers.js';
import friends from './screens/friends.js';
import conversations from './screens/conversations.js';
import messages from './screens/messages.js';
import activity from './screens/activity.js';
import settings from './screens/settings.js';

export const SCREENS = { servers, friends, conversations, messages, activity, settings };

export const NAME = 'Discord Cleanup';

/** Where the brand mark and the About section point. */
export const HOME = 'https://evade.tax';

const TABS = [
  { id: 'servers', name: 'Servers', label: 'Servers', glyph: 'servers' },
  { id: 'friends', name: 'Friends', label: 'Friends', glyph: 'friends' },
  { id: 'conversations', name: 'Direct messages', label: 'DMs', glyph: 'dms' },
  { id: 'messages', name: 'Messages', label: 'Messages', glyph: 'messages' },
  { id: 'activity', name: 'Activity', label: 'Activity', glyph: 'activity' },
  { id: 'settings', name: 'Settings', label: 'Settings', glyph: 'settings' },
];

const app = document.getElementById('app');
const overlays = document.getElementById('overlays');
setStage(overlays);
registerNotify({ toast, confirm });

let current = 'servers';
let teardown = null;
/** False until the worker has answered once, so the header can say "Connecting". */
let booted = false;

// ---- theme -----------------------------------------------------------------

// theme.js reads this key before first paint; keeping it in sync is what lets
// the popup open dark without a white flash.
const THEME_KEY = 'theme';

function applyTheme() {
  let choice = state.settings.panelTheme;
  try {
    if (choice) localStorage.setItem(THEME_KEY, choice);
    else choice = localStorage.getItem(THEME_KEY);
  } catch {
    /* storage unavailable: fall through to the default */
  }
  choice ||= 'auto';
  const resolved =
    choice === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
  document.documentElement.dataset.theme = resolved;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---- shell -----------------------------------------------------------------

const ctx = {
  go(id) {
    if (!SCREENS[id] || id === current) return;
    current = id;
    render();
  },
  rerender: () => render(),
  get screen() {
    return current;
  },
};

function render() {
  teardown?.();
  teardown = null;
  clear(app);

  const screen = SCREENS[current] ?? SCREENS.servers;
  const head = h('header.head');
  const tabs = h('nav.tabs', { role: 'tablist', 'aria-label': 'Tools' });
  const scroll = h('main.scroll');
  const foot = h('div.foot');

  app.append(head, tabs, add(h('div.body'), scroll, foot));

  for (const item of TABS) {
    tabs.append(
      add(
        h('button', {
          type: 'button',
          class: item.id === current ? 'is-on' : '',
          role: 'tab',
          title: item.name,
          'aria-label': item.name,
          'aria-selected': String(item.id === current),
          onClick: () => ctx.go(item.id),
        }),
        icon(item.glyph, 18),
        h('span', { text: item.label })
      )
    );
  }

  // Screens describe their own subtitle; the shell draws the rest of the header.
  const shell = {
    content: scroll,
    scroller: scroll,
    actionSlot: foot,
    ctx,
    setHead({ sub }) {
      clear(head).append(
        add(
          h('a.head__brand', {
            href: HOME,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: `${NAME} — ${HOME.replace('https://', '')}`,
          }),
          add(h('span.head__mark'), icon('mark', 18)),
          add(h('span.head__text'), h('span.head__name', { text: NAME }), h('span.head__sub', { text: sub }))
        ),
        statusPill()
      );
    },
  };

  shell.setHead({ sub: screen.tagline ?? '' });
  teardown = screen.mount(shell) || null;
}

/** The connection state, always visible in the header. */
function statusPill() {
  const [kind, label, title] = !booted
    ? ['wait', 'Connecting', 'Waiting for the extension to start']
    : state.connected
      ? ['on', 'Connected', state.user?.name ? `Signed in as ${state.user.name}` : 'Connected to Discord']
      : ['off', 'Not connected', 'Open Discord in a tab and let it finish loading'];
  return add(h('span.status', { title, role: 'status' }), h(`span.dot.dot--${kind}`), h('span', { text: label }));
}

// ---- data ------------------------------------------------------------------

async function boot() {
  try {
    const data = await call('bootstrap');
    state.settings = data.settings;
    state.connected = data.connected;
    state.user = data.user ?? null;
    if (data.jobs) state.jobs = data.jobs;
    booted = true;
    applyTheme();
    emit('connection');
    render();
  } catch (error) {
    booted = true;
    render();
    toast('Could not start', { text: explain(error.message), kind: 'error' });
    return;
  }

  if (!state.connected) return;
  const results = await Promise.allSettled([loadGuilds(), loadRelationships(), loadDms()]);
  if (results.some((r) => r.status === 'rejected')) {
    toast('Some data failed to load', { text: 'Open Discord in a tab and let it finish loading.', kind: 'warn' });
  }
  emit('data');
  render();
}

// ---- live ------------------------------------------------------------------

connectLive({
  jobs: ({ state: jobState }) => {
    const previous = state.jobs.active;
    state.jobs = jobState;
    if (previous && !jobState.active) {
      announce(jobState.history[0]);
      emit('job-finished', jobState.history[0]);
    }
    emit('jobs');
  },
  connection: async ({ connected }) => {
    if (!connected || state.connected) return;
    await boot();
    toast('Connected to Discord', { kind: 'ok' });
  },
});

let announced = null;
function announce(job) {
  if (!job || job.id === announced) return;
  announced = job.id;
  const detail = [
    `${job.ok} ${job.dryRun ? 'matched' : 'done'}`,
    job.failed ? `${job.failed} failed` : null,
    job.skipped ? `${job.skipped} skipped` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  if (job.status === 'error') toast('Run failed', { text: explain(job.error), kind: 'error', timeout: 7000 });
  else if (job.status === 'cancelled') toast('Stopped', { text: detail, kind: 'warn' });
  else if (job.status === 'interrupted') toast('Interrupted', { text: 'The browser suspended the extension.', kind: 'warn' });
  else toast(job.dryRun ? 'Preview complete' : 'Done', { text: detail, kind: job.failed ? 'warn' : 'ok' });
}

on('settings', applyTheme);

applyTheme();
render();
boot();

/** Progress card shared by every screen that can show a running job. */
export function progressCard(job, { onStop, onPause } = {}) {
  const unknown = job.total == null;
  const percent = unknown ? 0 : job.total ? Math.round((job.done / job.total) * 100) : 0;
  const done = job.done.toLocaleString();
  const line = unknown ? `${done} processed` : `${done} of ${job.total.toLocaleString()}`;

  return add(
    h('div.progress'),
    add(
      h('div.progress__top'),
      add(
        h('div', { style: { flex: '1', minWidth: '0' } }),
        h('div.progress__title', { text: job.title + (job.dryRun ? ' · preview' : '') }),
        h('div.progress__sub', {
          text:
            job.status === 'paused'
              ? `Paused · ${line}`
              : job.status === 'cancelling'
                ? 'Stopping after this item'
                : job.current
                  ? `${line} · ${job.current}`
                  : line,
        })
      ),
      onPause
        ? h(
            'button.iconbtn',
            { type: 'button', title: job.status === 'paused' ? 'Resume' : 'Pause', onClick: onPause },
            icon(job.status === 'paused' ? 'play' : 'pause', 15)
          )
        : null,
      onStop
        ? h(
            'button.btn.btn--sm.btn--danger',
            { type: 'button', disabled: job.status === 'cancelling', onClick: onStop },
            job.status === 'cancelling' ? 'Stopping' : 'Stop'
          )
        : null
    ),
    add(
      h('div.bar'),
      h('span.bar__fill', {
        class: unknown && job.status === 'running' ? 'is-flow' : '',
        style: unknown ? {} : { width: `${percent}%` },
      })
    )
  );
}
