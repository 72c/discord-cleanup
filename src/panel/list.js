// The selectable-list engine behind Servers, Friends and Direct messages.
//
// Every list screen has the same shape: a stats strip, a search box, a
// "Select all / Lock all" strip, the list, and the actions pinned at the foot.
//
// Locking is a local safety net: a locked item cannot be selected, so the one
// server you must never leave stays out of reach of "select all".

import { h, clear, add } from '../lib/dom.js';
import { state, saveSettings } from '../lib/store.js';
import { search, bulkStrip, empty, skeleton, tabbar, toast } from './ui.js';
import { explain } from '../lib/format.js';

export function createPicker(shell, config) {
  const { content, actionSlot } = shell;
  const selected = state.selection[config.key];
  const lockKey = config.lockKey || null;

  let items = [];
  let query = '';
  let tab = config.tabs?.[0]?.value ?? null;
  let loading = true;
  let error = null;

  const lockedIds = () => new Set(lockKey ? state.settings[lockKey] || [] : []);

  const inTab = (item) => !config.tabs || config.tabs.find((t) => t.value === tab).test(item);
  const inQuery = (item) =>
    !query.trim() || config.searchText(item).toLowerCase().includes(query.trim().toLowerCase());

  const visible = () => items.filter((item) => inTab(item) && inQuery(item));
  const isLocked = (item) => Boolean(config.lockedReason?.(item)) || lockedIds().has(item.id);
  const selectable = () => visible().filter((item) => !isLocked(item));
  const chosen = () => items.filter((item) => selected.has(item.id) && !isLocked(item));

  const api = {
    get items() {
      return items;
    },
    get tab() {
      return tab;
    },
    selected,
    visible,
    chosen,
    isLocked,
    refresh,
    render,
    clearSelection() {
      selected.clear();
      render();
    },
  };

  // ---- selection ----

  function toggle(id) {
    const item = items.find((entry) => entry.id === id);
    if (!item || isLocked(item)) return;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    render();
  }

  function toggleAll() {
    const pool = selectable();
    const allOn = pool.length > 0 && pool.every((item) => selected.has(item.id));
    for (const item of pool) {
      if (allOn) selected.delete(item.id);
      else selected.add(item.id);
    }
    render();
  }

  async function toggleLock(id) {
    if (!lockKey) return;
    const next = lockedIds();
    if (next.has(id)) next.delete(id);
    else {
      next.add(id);
      selected.delete(id);
    }
    await saveSettings({ [lockKey]: [...next] }).catch(() => {});
    render();
  }

  async function toggleLockAll() {
    if (!lockKey) return;
    const pool = visible().filter((item) => !config.lockedReason?.(item));
    const locked = lockedIds();
    const allLocked = pool.length > 0 && pool.every((item) => locked.has(item.id));
    for (const item of pool) {
      if (allLocked) locked.delete(item.id);
      else {
        locked.add(item.id);
        selected.delete(item.id);
      }
    }
    await saveSettings({ [lockKey]: [...locked] }).catch(() => {});
    render();
  }

  api.toggle = toggle;
  api.toggleLock = toggleLock;

  // ---- render ----

  function render() {
    clear(content);
    clear(actionSlot);

    const pool = selectable();
    const picked = chosen().length;
    const allOn = pool.length > 0 && pool.every((item) => selected.has(item.id));
    const someOn = !allOn && pool.some((item) => selected.has(item.id));

    shell.setHead({ sub: config.tagline(api) });

    if (config.stats) content.append(config.stats(api, { picked }));

    if (config.tabs) {
      content.append(
        tabbar(
          config.tabs.map((entry) => ({
            value: entry.value,
            label: entry.label,
            count: entry.count ? entry.count(items) : null,
          })),
          tab,
          (value) => {
            tab = value;
            render();
          }
        )
      );
    }

    content.append(
      search(query, (value) => {
        query = value;
        render();
      }, config.searchPlaceholder || 'Search')
    );

    const strip = [
      {
        label: 'Select all',
        state: allOn ? true : someOn ? 'mixed' : false,
        disabled: !pool.length,
        onClick: toggleAll,
      },
    ];
    if (lockKey) {
      const lockPool = visible().filter((item) => !config.lockedReason?.(item));
      const locked = lockedIds();
      const allLocked = lockPool.length > 0 && lockPool.every((item) => locked.has(item.id));
      const someLocked = !allLocked && lockPool.some((item) => locked.has(item.id));
      strip.push({
        label: 'Lock all',
        state: allLocked ? true : someLocked ? 'mixed' : false,
        disabled: !lockPool.length,
        title: 'Locked items cannot be selected',
        onClick: toggleLockAll,
      });
    }
    content.append(bulkStrip(strip));

    if (config.beforeList) add(content, ...[config.beforeList(api, { picked })].flat());

    if (loading) return void content.append(skeleton(6));
    if (error) {
      return void content.append(
        empty({ glyph: 'error', title: 'Could not load', text: explain(error), action: { label: 'Try again', onClick: refresh } })
      );
    }

    const rows = visible();
    if (!rows.length) {
      content.append(
        query
          ? empty({ glyph: 'search', title: 'No matches', text: `Nothing matched "${query}".` })
          : empty({ glyph: config.emptyGlyph || 'inbox', title: config.emptyTitle, text: config.emptyText })
      );
    } else {
      content.append(config.list ? config.list(rows, api) : plainList(rows, api));
      if (config.afterList) add(content, ...[config.afterList(api, { picked })].flat());
    }

    add(actionSlot, ...[config.foot(api, { picked })].flat());
  }

  function plainList(rows, listApi) {
    const list = h('div.rows');
    for (const item of rows) list.append(config.row(item, listApi));
    return list;
  }

  // ---- load ----

  async function refresh({ force = true } = {}) {
    loading = !items.length;
    error = null;
    render();
    try {
      items = await config.load({ force });
      for (const id of [...selected]) if (!items.some((item) => item.id === id)) selected.delete(id);
    } catch (failure) {
      error = failure.message;
    } finally {
      loading = false;
      render();
    }
  }

  // Deliberately not swallowed: a throw in here is a bug in a screen, and a
  // silent one leaves the list permanently stuck on its loading state.
  refresh({ force: false }).catch((failure) => {
    console.error('[Discord Cleanup] picker failed', failure);
    toast('Something went wrong', { text: explain(failure.message), kind: 'error' });
  });
  return api;
}

/** Small reload button for a screen's controls. */
export function refreshButton(onClick, label = 'Reload') {
  let busy = false;
  const button = h('button.btn.btn--sm.btn--soft', {
    type: 'button',
    text: label,
    onClick: async () => {
      if (busy) return;
      busy = true;
      try {
        await onClick();
      } catch (error) {
        toast('Reload failed', { text: explain(error.message), kind: 'error' });
      } finally {
        busy = false;
      }
    },
  });
  return button;
}
