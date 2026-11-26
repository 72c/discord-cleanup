// Persisted preferences. Pacing lives here too, because every job reads it.

export const PACING_PRESETS = {
  cautious: { minGap: 900, actionDelay: 1800, deleteDelay: 2200, jitter: 600 },
  balanced: { minGap: 400, actionDelay: 1000, deleteDelay: 1200, jitter: 300 },
  brisk: { minGap: 220, actionDelay: 550, deleteDelay: 650, jitter: 150 },
};

export const DEFAULTS = {
  // appearance
  reduceMotion: false,

  // pacing
  pacing: 'balanced',
  ...PACING_PRESETS.balanced,
  maxRetries: 5,

  // safety
  defaultDryRun: true,
  confirmThreshold: 10,
  protectOwned: true,
  skipPinned: true,

  // panel
  panelTheme: 'auto',
  panelWide: false,
  /** Guild ids the user has pinned out of reach of bulk selection. */
  lockedGuilds: [],
};

let cache = null;

export async function getSettings() {
  if (cache) return cache;
  const { settings } = await chrome.storage.local.get('settings');
  cache = { ...DEFAULTS, ...(settings || {}) };
  return cache;
}

export async function setSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  // Choosing a named preset rewrites the individual knobs it owns.
  if (patch.pacing && patch.pacing !== 'custom' && PACING_PRESETS[patch.pacing]) {
    Object.assign(next, PACING_PRESETS[patch.pacing]);
  } else if (['minGap', 'actionDelay', 'deleteDelay', 'jitter'].some((key) => key in patch)) {
    next.pacing = 'custom';
  }
  cache = next;
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function resetSettings() {
  cache = { ...DEFAULTS };
  await chrome.storage.local.set({ settings: cache });
  return cache;
}
