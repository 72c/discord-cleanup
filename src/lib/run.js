// One funnel for starting a job: confirm, dispatch, report.

import { call } from './bridge.js';
import { confirm, toast } from './notify.js';
import { state } from './store.js';
import { explain } from './format.js';

/**
 * @param {string} type      job type understood by the worker
 * @param {object} payload   job payload
 * @param {object} prompt    confirm() options; omit to start immediately
 * @returns {Promise<boolean>} whether the job actually started
 */
export async function runJob(type, payload, prompt = null) {
  if (state.jobs.active) {
    toast('Already running', { text: 'Stop the current job before starting another.', kind: 'warn' });
    return false;
  }
  if (prompt && !(await confirm(prompt))) return false;

  try {
    await call('startJob', { type, payload });
    return true;
  } catch (error) {
    toast('Could not start', { text: explain(error.message), kind: 'error' });
    return false;
  }
}

/**
 * Irreversible bulk actions ask for a typed phrase once they get big, using the
 * threshold from settings so the user decides where "big" starts.
 */
export const phraseFor = (count, phrase) =>
  count >= (state.settings.confirmThreshold ?? 10) ? phrase : null;
