import { readConfig, requireConfig } from '../lib/config.js';
import { readSession, clearSession, elapsedHours, elapsedMs } from '../lib/session.js';
import { makeGraphql, findProjectItem, updateTimeField } from '../lib/github.js';
import { formatDuration, roundHours } from '../lib/format.js';

export async function stopCommand(opts) {
  const session = readSession();
  if (!session) {
    console.error('No timer is running. Use `gh-timer start` to begin one.');
    process.exit(1);
  }

  const config = readConfig();
  // opts.repo overrides the session's recorded repoKey
  const repoKey = opts?.repo || session.repoKey;
  const repoConfig = requireConfig(config, repoKey);
  const { owner, repo, projectId, fieldId, fieldName } = repoConfig;

  const hours = roundHours(elapsedHours(session));
  const durationMs = elapsedMs(session);

  if (hours <= 0) {
    console.warn('Elapsed time is less than a second — nothing to log.');
    clearSession();
    return;
  }

  console.log(
    `Stopping timer for #${session.issueNumber} "${session.issueTitle}"\n` +
    `  Duration : ${formatDuration(durationMs)} (${hours}h)`
  );
  console.log('Updating GitHub Projects…');

  const gql = makeGraphql(config.token);

  // ── Find item in project ───────────────────────────────────────────────────
  let itemResult;
  try {
    itemResult = await findProjectItem(gql, projectId, session.issueNumber, fieldId);
  } catch (err) {
    console.error(`\nError reading project items: ${err.message}`);
    process.exit(1);
  }

  if (!itemResult) {
    console.error(
      `\nIssue #${session.issueNumber} is not in project. ` +
      `Add it to the project in GitHub first, then stop again.\n` +
      `(Your session is still active — run \`gh-timer cancel\` to discard it.)`
    );
    process.exit(1);
  }

  const { itemId, currentValue } = itemResult;
  const newValue = roundHours(currentValue + hours);

  // ── Update field ───────────────────────────────────────────────────────────
  try {
    await updateTimeField(gql, projectId, itemId, fieldId, newValue);
  } catch (err) {
    const msg = err.errors?.map(e => e.message).join('; ') || err.message;
    console.error(`\nFailed to update field: ${msg}`);
    process.exit(1);
  }

  clearSession();

  console.log('\n── Session logged ──────────────────────────────');
  console.log(`  Issue    : #${session.issueNumber} "${session.issueTitle}"`);
  console.log(`  Duration : ${formatDuration(durationMs)} (${hours}h)`);
  console.log(`  ${fieldName}: ${currentValue}h → ${newValue}h`);
}
