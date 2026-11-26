// The popup's component kit.
//
// Small, flat pieces. The window is 400px wide, so every element has to earn
// its pixels — borders and spacing do the work, not decoration.

import { h, icon, clear, add } from '../lib/dom.js';
import { initials } from '../lib/format.js';

/** Where toasts and sheets mount, set once by app.js. */
let stage = null;
export function setStage(node) {
  stage = node;
}

// ---- primitives ------------------------------------------------------------

export function check(state) {
  const suffix =
    state === true ? '.is-on' : state === 'mixed' ? '.is-mixed' : state === 'locked' ? '.is-locked' : '';
  const el = h(`span.check${suffix}`);
  if (state === true) el.append(icon('check', 12, 3));
  if (state === 'locked') el.append(icon('lock', 10));
  return el;
}

/** A stable hue per name, so the same server keeps the same tint. */
function hueOf(text = '') {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash % 360;
}

export function avatar(url, label, { round = false, size = '', tint = false } = {}) {
  const classes = ['span.avatar', round && '.avatar--round', size && `.avatar--${size}`, tint && '.avatar--tint']
    .filter(Boolean)
    .join('');
  const el = h(classes);
  const showInitials = () => {
    el.style.backgroundImage = '';
    el.textContent = initials(label);
    if (!tint) {
      el.classList.add('avatar--initials');
      el.style.setProperty('--h', hueOf(label));
    }
  };
  if (url) {
    el.style.backgroundImage = `url(${url})`;
    // A dead CDN hash falls back to initials rather than an empty square.
    const probe = new Image();
    probe.onerror = showInitials;
    probe.src = url;
  } else {
    showInitials();
  }
  return el;
}

export const badge = (text, kind = '') => h(`span.badge${kind ? `.badge--${kind}` : ''}`, { text });

export function row({
  state,
  media,
  name,
  sub,
  tail = [],
  locked = false,
  selected = false,
  onClick,
  nested = false,
  title,
  chevron,
}) {
  const classes = [
    onClick ? 'button.row' : 'div.row.row--static',
    selected && '.is-on',
    locked && '.is-locked',
    nested && '.row--nested',
  ]
    .filter(Boolean)
    .join('');

  return add(
    h(classes, onClick ? { type: 'button', title: title || '', onClick } : { title: title || '' }),
    state !== undefined ? check(state) : null,
    media,
    add(
      h('div.row__main'),
      typeof name === 'string' ? h('div.row__name', { text: name }) : h('div.row__name', null, name),
      sub ? h('div.row__sub', { text: sub }) : null
    ),
    tail.length || chevron !== undefined
      ? add(
          h('div.row__tail'),
          ...tail,
          chevron !== undefined ? h(`span.row__chev${chevron ? '.is-open' : ''}`, null, icon('chevron', 15)) : null
        )
      : null
  );
}

export const stat = (label, value, kind = '') =>
  add(
    h(`div.stat${kind ? `.stat--${kind}` : ''}`),
    h('div.stat__value', { text: String(value) }),
    h('div.stat__label', { text: label })
  );

export const stats = (...cards) => add(h(`div.stats${cards.length === 3 ? '.stats--3' : ''}`), ...cards);

export const h2 = (text) => h('div.h2', { text });
export const hint = (text) => h('div.hint', { text });
export const divider = () => h('div.divider');

/**
 * A section that stays folded away until asked for.
 *
 * Messages has a lot of controls and most runs need three of them, so the rest
 * live in here rather than as a sixth equal-weight section.
 */
export function fold({ title, count = 0, open, onToggle, body }) {
  const chev = icon('chevron', 14);
  chev.classList.add('fold__chev');
  return add(
    h(`div.fold${open ? '.is-open' : ''}`),
    add(
      h('button.fold__head', { type: 'button', 'aria-expanded': String(open), onClick: onToggle }),
      h('span.fold__title', { text: title }),
      count ? badge(`${count} set`, 'accent') : null,
      chev
    ),
    open ? add(h('div.fold__body'), body()) : null
  );
}

/** A numbered step: heading, optional note, then its controls. */
export function step({ n, title, note, waiting = false, children }) {
  return add(
    h(`div.step${waiting ? '.is-waiting' : ''}`),
    add(
      h('div.step__head'),
      h('span.step__n', { text: String(n) }),
      h('span.step__title', { text: title }),
      note ? h('span.step__note', { text: note }) : null
    ),
    add(h('div.step__stack'), ...[children].flat())
  );
}

export function notice(text, { kind = '', glyph = 'info', action = null } = {}) {
  return add(
    h(`div.notice${kind ? `.notice--${kind}` : ''}`),
    add(h('span.notice__icon'), icon(glyph, 15)),
    add(h('div.notice__body'), typeof text === 'string' ? h('span', { text }) : text),
    action ? h('button.btn.btn--sm.btn--soft', { type: 'button', text: action.label, onClick: action.onClick }) : null
  );
}

export function search(value, onInput, placeholder = 'Search') {
  let input;
  const clearBtn = h('button.search__clear', {
    type: 'button',
    hidden: !value,
    'aria-label': 'Clear search',
    onClick: () => {
      input.value = '';
      clearBtn.hidden = true;
      onInput('');
      input.focus();
    },
  });
  clearBtn.append(icon('close', 11, 3));
  input = h('input', {
    type: 'text',
    value,
    placeholder,
    spellcheck: false,
    autocomplete: 'off',
    onInput: (event) => {
      clearBtn.hidden = !event.target.value;
      onInput(event.target.value);
    },
  });
  return h('div.search', null, icon('search', 15), input, clearBtn);
}

/** The "Select all / Lock all" strip above a list. */
export function bulkStrip(items) {
  return add(
    h('div.bulk'),
    ...items.map((item) =>
      add(
        h('button.bulk__item', {
          type: 'button',
          disabled: item.disabled,
          title: item.title || '',
          'aria-pressed': String(item.state === true),
          onClick: item.onClick,
        }),
        check(item.state),
        h('span', { text: item.label })
      )
    )
  );
}

export function empty({ glyph = 'inbox', title, text, action }) {
  return add(
    h('div.empty'),
    add(h('div.empty__icon'), icon(glyph, 20)),
    h('div.empty__title', { text: title }),
    text ? h('div.empty__text', { text }) : null,
    action ? h('button.btn.btn--primary.btn--sm', { type: 'button', text: action.label, onClick: action.onClick }) : null
  );
}

export const skeleton = (count = 6) =>
  add(h('div.skeleton'), ...Array.from({ length: count }, () => h('div.skeleton__row')));

// ---- form ------------------------------------------------------------------

export const field = (label, control, helper) =>
  add(
    h('div.field'),
    label ? h('label.field__label', { text: label }) : null,
    control,
    helper ? h('div.hint', { text: helper }) : null
  );

export const pair = (a, b) => add(h('div.pair'), a, b);

export function input({ value = '', placeholder = '', type = 'text', mono = false, onInput, ...rest }) {
  return h(`input.input${mono ? '.input--mono' : ''}`, {
    type,
    value,
    placeholder,
    spellcheck: false,
    autocomplete: 'off',
    onInput: (event) => onInput?.(event.target.value),
    ...rest,
  });
}

export const textarea = ({ value = '', placeholder = '', onInput, rows }) =>
  h('textarea.input', {
    value,
    placeholder,
    spellcheck: false,
    rows,
    onInput: (event) => onInput?.(event.target.value),
  });

/** Only one menu is ever open; opening a second closes the first. */
let liveMenu = null;

export function closeDropdown() {
  liveMenu?.();
}

/**
 * Replaces the native `<select>`.
 *
 * A native select cannot carry a second line, cannot be styled to match the
 * rest of the popup, and opens an OS menu that looks like nothing else here. This is a
 * trigger plus a popover mounted on the overlay stage — which is what lets it
 * escape the scroller's clipping and flip above the trigger when it sits near
 * the floor of a 580px window.
 *
 * `options` may be an array or a function returning one, so a dependent
 * dropdown (the channels of whichever server is chosen) re-reads its list
 * every time it opens rather than going stale.
 *
 * Each option is
 * `{ value, label, sub?, search?, glyph?, iconUrl?, avatar?, round?, group? }`; set
 * `avatar` to keep the icon column even when the CDN hash is missing.
 */
export function select(options, value, onChange, config = {}) {
  const {
    placeholder = 'Choose…',
    searchable = null,
    small = false,
    glyph = null,
    disabled = false,
    empty: emptyText = 'Nothing to choose from',
  } = config;

  const all = () => (typeof options === 'function' ? options() : options) || [];
  let current = value ?? '';

  const valueEl = h('span.dd__value');
  const subEl = h('span.dd__sub');
  const caret = icon('chevron', 15);
  caret.classList.add('dd__caret');

  const trigger = add(
    h(`button.dd${small ? '.dd--sm' : ''}`, {
      type: 'button',
      disabled,
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      onClick: () => (trigger.classList.contains('is-open') ? liveMenu?.() : open()),
      onKeydown: (event) => {
        if (trigger.classList.contains('is-open')) return;
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      },
    }),
    glyph ? add(h('span.dd__icon'), icon(glyph, 14)) : null,
    add(h('span.dd__main'), valueEl, subEl),
    caret
  );

  function paint() {
    const chosen = all().find((option) => String(option.value) === String(current));
    valueEl.textContent = chosen ? chosen.label : placeholder;
    valueEl.classList.toggle('is-empty', !chosen);
    subEl.textContent = chosen?.sub || '';
    subEl.hidden = !chosen?.sub;
  }
  paint();

  /** Lets a screen move the selection without rebuilding the control. */
  trigger.setValue = (next) => {
    current = next ?? '';
    paint();
  };
  trigger.refresh = paint;

  function open() {
    liveMenu?.();
    const items = all();
    const useSearch = searchable ?? items.length > 8;
    let query = '';
    let shown = items;
    let active = Math.max(0, items.findIndex((option) => String(option.value) === String(current)));

    const listEl = h('div.dd__list', { role: 'listbox' });
    const searchInput = h('input', {
      type: 'text',
      placeholder: 'Search',
      spellcheck: 'false',
      onInput: (event) => {
        query = event.target.value;
        active = 0;
        draw();
      },
    });

    const menu = add(
      h('div.dd__menu', { tabindex: '-1', onKeydown: onKey }),
      useSearch ? add(h('div.dd__search'), icon('search', 13), searchInput) : null,
      listEl
    );

    function media(option) {
      // The shared avatar, so a missing or dead CDN hash falls back to
      // initials rather than dropping the icon column for that one row.
      if (option.avatar || option.iconUrl) {
        return avatar(option.iconUrl, option.label, { round: option.round });
      }
      if (option.glyph) return add(h('span.dd__opt-icon.dd__opt-icon--plain'), icon(option.glyph, 14));
      return null;
    }

    function draw() {
      clear(listEl);
      const needle = query.trim().toLowerCase();
      // Deliberately not the sub-line: it is usually boilerplate ("Direct
      // message"), and matching it makes every row a hit for most letters.
      // An option that wants more terms than its label supplies says so.
      shown = needle
        ? items.filter((option) => (option.search ?? option.label).toLowerCase().includes(needle))
        : items;

      if (!shown.length) {
        listEl.append(h('div.dd__empty', { text: needle ? `Nothing matched "${query.trim()}"` : emptyText }));
        return;
      }
      active = Math.min(Math.max(active, 0), shown.length - 1);

      let group = null;
      shown.forEach((option, index) => {
        if (option.group && option.group !== group) {
          group = option.group;
          listEl.append(h('div.dd__group', { text: option.group }));
        }
        const on = String(option.value) === String(current);
        listEl.append(
          add(
            h('button.dd__opt', {
              type: 'button',
              role: 'option',
              tabindex: '-1',
              'aria-selected': String(on),
              class: `${on ? 'is-on' : ''} ${index === active ? 'is-active' : ''}`.trim(),
              onMouseenter: () => {
                active = index;
                paintActive();
              },
              onClick: () => choose(option),
            }),
            media(option),
            add(
              h('span.dd__opt-main'),
              h('span.dd__opt-name', { text: option.label }),
              option.sub ? h('span.dd__opt-sub', { text: option.sub }) : null
            ),
            add(h('span.dd__opt-check'), icon('check', 13, 2.6))
          )
        );
      });
      paintActive();
    }

    function paintActive() {
      const nodes = [...listEl.querySelectorAll('.dd__opt')];
      nodes.forEach((node, index) => node.classList.toggle('is-active', index === active));
      nodes[active]?.scrollIntoView({ block: 'nearest' });
    }

    function choose(option) {
      current = option.value;
      paint();
      close();
      trigger.focus();
      onChange(option.value, option);
    }

    function onKey(event) {
      const count = listEl.querySelectorAll('.dd__opt').length;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        trigger.focus();
      } else if (event.key === 'ArrowDown' && count) {
        event.preventDefault();
        active = (active + 1) % count;
        paintActive();
      } else if (event.key === 'ArrowUp' && count) {
        event.preventDefault();
        active = (active - 1 + count) % count;
        paintActive();
      } else if (event.key === 'Home' && count) {
        event.preventDefault();
        active = 0;
        paintActive();
      } else if (event.key === 'End' && count) {
        event.preventDefault();
        active = count - 1;
        paintActive();
      } else if (event.key === 'Enter' && count) {
        event.preventDefault();
        listEl.querySelectorAll('.dd__opt')[active]?.click();
      } else if (event.key === 'Tab') {
        close();
      }
    }

    /* The menu is fixed, so it has to be told where the trigger is — and told
       again if the window changes shape under it. */
    function place() {
      const box = trigger.getBoundingClientRect();
      const below = window.innerHeight - box.bottom - 10;
      const above = box.top - 10;
      const up = below < 170 && above > below;

      menu.dataset.placement = up ? 'top' : 'bottom';
      menu.style.maxHeight = `${Math.max(120, Math.min(268, up ? above : below))}px`;
      menu.style.width = `${Math.max(box.width, 180)}px`;

      const height = menu.offsetHeight;
      menu.style.top = `${up ? Math.max(8, box.top - height - 6) : box.bottom + 6}px`;
      menu.style.left = `${Math.min(Math.max(8, box.left), Math.max(8, window.innerWidth - menu.offsetWidth - 8))}px`;
    }

    function onDocDown(event) {
      if (!menu.contains(event.target) && !trigger.contains(event.target)) close();
    }

    // Scrolling the page moves the trigger out from under a fixed menu, so the
    // menu closes — but scrolling the option list is not that, and the
    // keyboard's own scrollIntoView would otherwise slam it shut.
    function onDocScroll(event) {
      if (!menu.contains(event.target)) close();
    }

    let closing = false;
    function close() {
      if (closing) return;
      closing = true;
      liveMenu = null;
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('scroll', onDocScroll, true);
      window.removeEventListener('resize', close);
      trigger.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.classList.add('is-out');
      menu.addEventListener('animationend', () => menu.remove(), { once: true });
      // A dropped animationend (reduced motion, background tab) would otherwise
      // leave the menu on screen forever.
      setTimeout(() => menu.remove(), 300);
    }

    (stage || document.body).append(menu);
    draw();
    place();
    trigger.classList.add('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('scroll', onDocScroll, true);
    window.addEventListener('resize', close);
    liveMenu = close;
    if (useSearch) searchInput.focus();
    else menu.focus({ preventScroll: true });
  }

  return trigger;
}

export function toggle({ title, desc, checked, onChange }) {
  return add(
    h('label.switch'),
    add(h('div.switch__body'), h('div.switch__title', { text: title }), desc ? h('div.switch__desc', { text: desc }) : null),
    h('input', { type: 'checkbox', checked, onChange: (event) => onChange(event.target.checked) }),
    h('span.switch__track')
  );
}

export function slider({ min, max, step = 1, value, format, onChange }) {
  let readout;
  const paint = (el) => el.style.setProperty('--fill', `${((el.value - min) / (max - min)) * 100}%`);
  const el = h('input', {
    type: 'range',
    min,
    max,
    step,
    value,
    ref: paint,
    onInput: (event) => {
      paint(event.target);
      readout.textContent = format(Number(event.target.value));
    },
    onChange: (event) => onChange(Number(event.target.value)),
  });
  readout = h('span.slider__value', { text: format(value) });
  return h('div.slider', null, el, readout);
}

export function tabbar(options, value, onChange) {
  return add(
    h('div.tabbar', { role: 'tablist' }),
    ...options.map((option) =>
      add(
        h('button', {
          type: 'button',
          class: option.value === value ? 'is-on' : '',
          role: 'tab',
          'aria-selected': String(option.value === value),
          onClick: () => onChange(option.value),
        }),
        h('span', { text: option.label }),
        option.count != null ? h('span.tabbar__count', { text: String(option.count) }) : null
      )
    )
  );
}

// ---- feedback --------------------------------------------------------------

const TOAST_ICON = { ok: 'ok', error: 'error', warn: 'warn', info: 'info' };

export function toast(title, { text = '', kind = 'info', timeout = 3600 } = {}) {
  if (!stage) return () => {};
  let host = stage.querySelector('.toasts');
  if (!host) {
    host = h('div.toasts');
    stage.append(host);
  }
  const node = add(
    h(`div.toast.toast--${kind}`, { role: 'status' }),
    add(h('span.toast__mark'), icon(TOAST_ICON[kind] || 'info', 15)),
    add(h('div', { style: { flex: '1', minWidth: '0' } }),
      h('div.toast__title', { text: title }),
      text ? h('div.toast__text', { text }) : null)
  );
  host.append(node);

  const dismiss = () => {
    node.classList.add('is-out');
    node.addEventListener('animationend', () => node.remove(), { once: true });
  };
  const timer = setTimeout(dismiss, timeout);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    dismiss();
  });
  return dismiss;
}

/**
 * A sheet that rises over the popup. Big destructive runs ask for a typed
 * phrase before the confirm button unlocks.
 */
export function confirm({
  title,
  message,
  items = [],
  confirmLabel = 'Continue',
  cancelLabel = 'Cancel',
  danger = true,
  requirePhrase = null,
}) {
  return new Promise((resolve) => {
    if (!stage) return resolve(false);
    let go;
    let typed;

    const close = (value) => {
      sheet.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(false);
      }
      if (event.key === 'Enter' && !go.disabled) {
        event.preventDefault();
        close(true);
      }
    };

    const card = add(
      h('div.sheet__card', { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title }),
      add(h(`div.sheet__icon${danger ? '' : '.sheet__icon--calm'}`), icon(danger ? 'warn' : 'info', 17)),
      h('div.sheet__title', { text: title }),
      message ? h('div.sheet__text', { text: message }) : null,
      items.length
        ? add(
            h('ul.sheet__list'),
            ...items.slice(0, 7).map((item) => h('li', { text: `• ${item}` })),
            items.length > 7 ? h('li', { text: `and ${items.length - 7} more` }) : null
          )
        : null,
      requirePhrase
        ? field(
            `Type ${requirePhrase} to confirm`,
            input({
              mono: true,
              placeholder: requirePhrase,
              ref: (el) => (typed = el),
              onInput: (value) => (go.disabled = value.trim().toLowerCase() !== requirePhrase.toLowerCase()),
            })
          )
        : null,
      add(
        h('div.sheet__actions'),
        h('button.btn.btn--soft', { type: 'button', text: cancelLabel, onClick: () => close(false) }),
        h('button', {
          type: 'button',
          class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`,
          text: confirmLabel,
          disabled: Boolean(requirePhrase),
          ref: (el) => (go = el),
          onClick: () => close(true),
        })
      )
    );

    const sheet = h('div.sheet', { onClick: (event) => event.target === sheet && close(false) }, card);
    stage.append(sheet);
    document.addEventListener('keydown', onKey, true);
    (typed || go).focus();
  });
}

export { clear, add, h, icon };
