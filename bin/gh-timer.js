#!/usr/bin/env node

import { Command } from 'commander';
import { initCommand } from '../src/commands/init.js';
import { startCommand } from '../src/commands/start.js';
import { stopCommand } from '../src/commands/stop.js';
import { statusCommand } from '../src/commands/status.js';
import { cancelCommand } from '../src/commands/cancel.js';
import { uiCommand } from '../src/commands/ui.js';

const program = new Command();

program
  .name('gh-timer')
  .description('Track time on GitHub issues and log to GitHub Projects v2')
  .version('1.0.0');

program
  .command('init')
  .description('Interactive setup: configure a repo and time-tracking field')
  .option('--repo <owner/repo>', 'Repo to configure (default: prompted)')
  .action(async (opts) => {
    await wrap(() => initCommand(opts));
  });

program
  .command('start')
  .description('Start a timer for an issue assigned to you')
  .option('--repo <owner/repo>', 'Override default repo')
  .action(async (opts) => {
    await wrap(() => startCommand(opts));
  });

program
  .command('stop')
  .description('Stop the timer and log elapsed time to GitHub Projects')
  .option('--repo <owner/repo>', 'Override repo (normally inferred from session)')
  .action(async (opts) => {
    await wrap(() => stopCommand(opts));
  });

program
  .command('status')
  .description('Show the currently running timer')
  .action(() => statusCommand());

program
  .command('cancel')
  .description('Discard the current timer without logging to GitHub')
  .action(async () => {
    await wrap(() => cancelCommand());
  });

program
  .command('ui')
  .description('Open the browser timer UI (serves on localhost:7777)')
  .action(async () => {
    await wrap(() => uiCommand());
  });

async function wrap(fn) {
  try {
    await fn();
  } catch (err) {
    // Surface clean messages for known error shapes; stack trace only in debug mode
    const isGraphQL = err.name === 'GraphqlResponseError';
    if (isGraphQL) {
      const messages = err.errors?.map(e => e.message).join('\n  ') || err.message;
      console.error(`GitHub API error:\n  ${messages}`);
    } else {
      console.error(`Error: ${err.message}`);
    }
    if (process.env.GH_TIMER_DEBUG) console.error(err);
    process.exitCode = 1;
  }
}

program.parse();
