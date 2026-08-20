import inquirer from 'inquirer';
import { readSession, clearSession, elapsedMs } from '../lib/session.js';
import { formatDuration } from '../lib/format.js';

const CONFIRM_THRESHOLD_MS = 3 * 60 * 1000; // 3 minutes

export async function cancelCommand(opts = {}) {
  const session = readSession();
  if (!session) {
    console.log('No timer running. Nothing to cancel.');
    return;
  }

  const ms = elapsedMs(session);
  const elapsed = formatDuration(ms);

  console.log(`Current timer: #${session.issueNumber} "${session.issueTitle}" (${elapsed} elapsed)`);

  if (!opts.force && ms >= CONFIRM_THRESHOLD_MS) {
    const { confirmed } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirmed',
        message: `Discard ${elapsed} of tracked time without logging to GitHub?`,
        default: false,
      },
    ]);

    if (!confirmed) {
      console.log('Cancelled. Timer still running.');
      return;
    }
  }

  clearSession();
  console.log('Timer discarded. No time was logged to GitHub.');
}
