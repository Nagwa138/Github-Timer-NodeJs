import inquirer from 'inquirer';
import { readConfig, requireConfig } from '../lib/config.js';
import { readSession, writeSession, elapsedMs } from '../lib/session.js';
import { getAssignedIssues, getAllOpenIssues } from '../lib/github.js';
import { formatDuration } from '../lib/format.js';

export async function startCommand(opts) {
  const config = readConfig();
  const repoConfig = requireConfig(config, opts.repo);
  const { owner, repo, key } = repoConfig;

  // ── Check for existing session ─────────────────────────────────────────────
  const session = readSession();
  if (session) {
    const elapsed = formatDuration(elapsedMs(session));
    console.warn(
      `Timer already running: #${session.issueNumber} "${session.issueTitle}" (${elapsed} elapsed)`
    );
    const { action } = await inquirer.prompt([
      {
        type: 'select',
        name: 'action',
        message: 'What would you like to do?',
        choices: [
          { name: 'Stop the current timer first (logs time to GitHub)', value: 'stop' },
          { name: 'Cancel the current timer (discards it)', value: 'cancel' },
          { name: 'Keep it running (abort)', value: 'abort' },
        ],
      },
    ]);

    if (action === 'abort') {
      console.log('Keeping existing timer. Nothing changed.');
      return;
    }

    if (action === 'stop') {
      const { stopCommand } = await import('./stop.js');
      await stopCommand({ repo: session.repoKey });
    } else {
      const { cancelCommand } = await import('./cancel.js');
      await cancelCommand({ force: true });
    }
  }

  // ── Fetch issues ───────────────────────────────────────────────────────────
  const login = config.login;
  console.log(`Fetching open issues assigned to @${login} in ${owner}/${repo}…`);

  let issues;
  try {
    issues = await getAssignedIssues(config.token, owner, repo, login);
  } catch (err) {
    throw new Error(`Failed to fetch issues: ${err.message}`);
  }

  // ── Fallback when nothing is assigned ─────────────────────────────────────
  if (issues.length === 0) {
    console.log(`No open issues assigned to @${login} in ${owner}/${repo}.`);

    const { showAll } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'showAll',
        message: 'Show all open issues in the repo instead?',
        default: true,
      },
    ]);

    if (!showAll) return;

    try {
      issues = await getAllOpenIssues(config.token, owner, repo);
    } catch (err) {
      throw new Error(`Failed to fetch issues: ${err.message}`);
    }

    if (issues.length === 0) {
      console.log(`No open issues in ${owner}/${repo}.`);
      return;
    }
  }

  // ── Pick issue ─────────────────────────────────────────────────────────────
  const { issueNumber } = await inquirer.prompt([
    {
      type: 'select',
      name: 'issueNumber',
      message: 'Which issue are you working on?',
      choices: issues.map(i => ({
        name: `#${i.number}  ${i.title}`,
        value: i.number,
      })),
    },
  ]);

  const issue = issues.find(i => i.number === issueNumber);

  writeSession({
    issueNumber: issue.number,
    issueTitle: issue.title,
    startTime: Date.now(),
    repoKey: key,
  });

  console.log(`\nTimer started: #${issue.number} "${issue.title}"`);
  console.log('Run `gh-timer status` to check elapsed time, `gh-timer stop` to log it.');
}
