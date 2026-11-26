// Presentation helpers. No DOM, no state — just values in, strings out.

export const num = (value) => (value == null ? '—' : Number(value).toLocaleString());

export function plural(count, one, many = `${one}s`) {
  return `${num(count)} ${count === 1 ? one : many}`;
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const UNITS = [
  ['year', 31_536_000_000],
  ['month', 2_592_000_000],
  ['week', 604_800_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

export function ago(ms) {
  if (!ms) return 'unknown';
  const delta = ms - Date.now();
  for (const [unit, size] of UNITS) {
    if (Math.abs(delta) >= size) return RELATIVE.format(Math.round(delta / size), unit);
  }
  return 'just now';
}

export const dateOnly = (ms) =>
  ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';

export const clock = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour12: false });

export function duration(msSpan) {
  if (msSpan == null) return '—';
  const total = Math.round(msSpan / 1000);
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${total % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[1][0]).toUpperCase();
}

export const guildIcon = (id, hash, size = 64) =>
  hash ? `https://cdn.discordapp.com/icons/${id}/${hash}.webp?size=${size}` : null;

export const userAvatar = (id, hash, size = 64) =>
  hash ? `https://cdn.discordapp.com/avatars/${id}/${hash}.webp?size=${size}` : null;

export const groupIcon = (id, hash, size = 64) =>
  hash ? `https://cdn.discordapp.com/channel-icons/${id}/${hash}.webp?size=${size}` : null;

/** Turns the worker's error codes into something a person can act on. */
export function explain(code) {
  const messages = {
    no_token: 'Not connected to Discord yet — open Discord in a tab.',
    unauthorized: 'Discord rejected the session. Reload your Discord tab.',
    rate_limited: 'Discord is rate limiting heavily. Try again in a few minutes.',
    network_error: 'Network request failed.',
    busy: 'Another job is already running.',
    too_many_failures: 'Stopped after too many consecutive failures.',
    'Missing Access': 'No access to that channel.',
    'Missing Permissions': 'Missing permission for that action.',
  };
  return messages[code] || code || 'Something went wrong.';
}

export function csv(rows) {
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  if (!rows.length) return '';
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [headers.join(','), ...rows.map((row) => headers.map((key) => escape(row[key])).join(','))].join('\n');
}

export function download(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
