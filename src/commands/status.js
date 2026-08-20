import { readSession, elapsedMs } from '../lib/session.js';
import { formatDuration } from '../lib/format.js';

export function statusCommand() {
  const session = readSession();
  if (!session) {
    console.log('No timer running.');
    return;
  }

  const elapsed = formatDuration(elapsedMs(session));
  console.log(`Timer running: #${session.issueNumber} "${session.issueTitle}"`);
  console.log(`  Elapsed : ${elapsed}`);
  console.log(`  Repo    : ${session.repoKey}`);
  console.log(`  Started : ${new Date(session.startTime).toLocaleString()}`);
}
