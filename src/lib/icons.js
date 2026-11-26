// Icon path data.
//
// The panel lives in a shadow root, where an <svg><use> sprite defined in the
// page would not resolve — so every glyph is drawn inline from here instead.
// Each entry is the inner markup of a 24×24 stroked icon unless it opts out
// with `fill`.

export const ICONS = {
  // navigation
  chevron: '<path d="M9 5.5 15.5 12 9 18.5"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  expand: '<path d="M4 9.5V4.5h5M20 14.5v5h-5"/><path d="M4.5 4.5l6 6M19.5 19.5l-6-6"/>',
  collapse: '<path d="M9.5 4v5h-5M14.5 20v-5h5"/><path d="M9.5 9.5l-5.5-5.5M14.5 14.5l5.5 5.5"/>',

  // tools
  servers: '<rect x="3" y="4" width="18" height="7" rx="2.5"/><rect x="3" y="13" width="18" height="7" rx="2.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  friends: '<circle cx="9" cy="8" r="3.4"/><path d="M2.6 20a6.4 6.4 0 0 1 12.8 0"/><path d="M16.4 5.3a3.4 3.4 0 0 1 0 6.4M17.9 14.5a6.4 6.4 0 0 1 3.5 5.5"/>',
  dms: '<path d="M21 12a8 8 0 0 1-8 8H7l-4 2.5V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z"/><path d="M9 11h6M9 14.5h3.5"/>',
  messages: '<path d="M4 7h16M7 4.5h10"/><path d="M5.5 10h13l-.9 9.2a2 2 0 0 1-2 1.8H8.4a2 2 0 0 1-2-1.8L5.5 10Z"/><path d="M10 13.5v4M14 13.5v4"/>',
  hash: '<path d="M5.6 9.2h13.2M5.2 15h13.2"/><path d="M10.7 3.6 8.4 20.4M16.6 3.6 14.3 20.4"/>',
  text: '<path d="M4.8 6.6h14.4M4.8 11.6h14.4M4.8 16.6h8.6"/>',
  activity: '<path d="M3 12h4l2.5-6.5 5 13L17 12h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M18.9 14.3a1.5 1.5 0 0 0 .3 1.7l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.5 1.5 0 0 0-1.7-.3 1.5 1.5 0 0 0-.9 1.4V20a2 2 0 1 1-4 0v-.1a1.5 1.5 0 0 0-1-1.4 1.5 1.5 0 0 0-1.7.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.5 1.5 0 0 0 .3-1.7 1.5 1.5 0 0 0-1.4-.9H4a2 2 0 1 1 0-4h.1a1.5 1.5 0 0 0 1.4-1 1.5 1.5 0 0 0-.3-1.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.5 1.5 0 0 0 1.7.3H10a1.5 1.5 0 0 0 .9-1.4V4a2 2 0 1 1 4 0v.1a1.5 1.5 0 0 0 .9 1.4 1.5 1.5 0 0 0 1.7-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.5 1.5 0 0 0-.3 1.7V10a1.5 1.5 0 0 0 1.4.9H20a2 2 0 1 1 0 4h-.1a1.5 1.5 0 0 0-1.4.9Z"/>',

  // actions
  check: '<path d="M5 12.5 10 17l9-10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.8-6.3L20.5 8"/><path d="M20.5 3.5V8H16"/>',
  leave: '<path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14"/><path d="M10 8.5 6 12l4 3.5M6 12h9"/>',
  trash: '<path d="M4 7h16M7 4.5h10"/><path d="M5.5 10h13l-.9 9.2a2 2 0 0 1-2 1.8H8.4a2 2 0 0 1-2-1.8L5.5 10Z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.8a4 4 0 0 1 7.5-1.9"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.2a2 2 0 0 1 1.5.7l1.1 1.3h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9.5Z"/>',
  block: '<circle cx="12" cy="12" r="8.5"/><path d="m6.2 6.2 11.6 11.6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
  download: '<path d="M12 3.5v11M8 11l4 4 4-4"/><path d="M4 17.5v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
  link: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',

  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',

  // status
  ok: '<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
  error: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V13M12 16.3h.01"/>',
  warn: '<path d="M12 3.8 21.5 20h-19L12 3.8Z"/><path d="M12 10v4.3M12 17.2h.01"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
  inbox: '<path d="M3.5 13 6 5.8a2 2 0 0 1 1.9-1.3h8.2A2 2 0 0 1 18 5.8L20.5 13v4.7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V13Z"/><path d="M3.5 13H8l1.2 2.4h5.6L16 13h4.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
  moon: '<path d="M20 13.5A8.2 8.2 0 0 1 10.5 4a8.5 8.5 0 1 0 9.5 9.5Z"/>',
  pause: '<rect x="7" y="5" width="3.6" height="14" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.4" y="5" width="3.6" height="14" rx="1.4" fill="currentColor" stroke="none"/>',
  play: '<path d="M8 5.6c0-1.2 1.3-1.9 2.3-1.3l9 6.4c.9.6.9 2 0 2.6l-9 6.4c-1 .7-2.3 0-2.3-1.3V5.6Z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.6" fill="currentColor" stroke="none"/>',
  // The brand mark: two sparkles, filled so they hold up at 16px.
  mark: '<path fill="currentColor" stroke="none" d="M10.25 6.5c.5 3.9 3.1 6.5 7 7-3.9.5-6.5 3.1-7 7-.5-3.9-3.1-6.5-7-7 3.9-.5 6.5-3.1 7-7Z"/><path fill="currentColor" stroke="none" d="M17.75 3.5c.2 1.6 1.4 2.8 3 3-1.6.2-2.8 1.4-3 3-.2-1.6-1.4-2.8-3-3 1.6-.2 2.8-1.4 3-3Z"/>',
};
