import inquirer from 'inquirer';
import { readConfig, writeConfig, resolveRepoConfig } from '../lib/config.js';
import { makeGraphql, getAuthenticatedUser, listProjects, getProjectFieldsById } from '../lib/github.js';

export async function initCommand(opts) {
  const repoFlag = opts.repo;
  const existingConfig = readConfig() || { repos: {} };

  console.log('── gh-timer setup ──────────────────────────────');

  // ── Token ─────────────────────────────────────────────────────────────────
  const { token } = await inquirer.prompt([
    {
      type: 'password',
      name: 'token',
      message: 'GitHub Personal Access Token (needs repo + project scopes):',
      default: existingConfig.token || '',
      validate: v => v.trim().length > 0 || 'Token is required',
    },
  ]);

  console.log('Verifying token…');
  let login;
  try {
    const user = await getAuthenticatedUser(token.trim());
    login = user.login;
    console.log(`  Authenticated as: ${login}`);
  } catch {
    console.error('Token verification failed. Check the token and try again.');
    process.exit(1);
  }

  // ── Repo ───────────────────────────────────────────────────────────────────
  let defaultRepoAnswer = repoFlag || '';
  if (!defaultRepoAnswer) {
    const existing = resolveRepoConfig(existingConfig, null);
    if (existing) defaultRepoAnswer = existing.key;
  }

  const { repoInput } = await inquirer.prompt([
    {
      type: 'input',
      name: 'repoInput',
      message: 'Repository (owner/repo):',
      default: defaultRepoAnswer,
      validate: v => /^[^/]+\/[^/]+$/.test(v.trim()) || 'Must be in owner/repo format',
    },
  ]);

  const repoKey = repoInput.trim();
  const [owner, repo] = repoKey.split('/');

  const existingRepoConfig = existingConfig.repos?.[repoKey] || {};

  // ── List and pick project ──────────────────────────────────────────────────
  console.log(`Fetching projects for ${owner}…`);
  const gql = makeGraphql(token.trim());
  let projectList;
  try {
    projectList = await listProjects(gql, owner);
  } catch (err) {
    console.error(`\nError: ${err.message}`);
    process.exit(1);
  }

  if (projectList.length === 0) {
    console.error(
      `\nNo GitHub Projects v2 found for "${owner}".\n\n` +
      `Most likely cause: your token is missing the project scope.\n` +
      `  Classic token  → add the "project" scope (or "read:project" for read-only)\n` +
      `  Fine-grained   → grant "Projects" → Read and write permission\n\n` +
      `Re-generate the token, then run \`gh-timer init\` again.`
    );
    process.exit(1);
  }

  const { selectedProjectId } = await inquirer.prompt([
    {
      type: 'select',
      name: 'selectedProjectId',
      message: `Which GitHub Project? (${owner})`,
      choices: projectList.map(p => ({ name: `#${p.number}  ${p.title}`, value: p.id })),
      default: existingRepoConfig.projectId || projectList[0].id,
    },
  ]);

  let project;
  try {
    project = await getProjectFieldsById(gql, selectedProjectId);
  } catch (err) {
    console.error(`\nError: ${err.message}`);
    process.exit(1);
  }

  const numberFields = project.fields.nodes.filter(f => f.dataType === 'NUMBER');

  if (numberFields.length === 0) {
    console.error(
      `Project "${project.title}" has no Number fields.\n` +
      `Add a Number field in GitHub Projects to track time, then re-run init.`
    );
    process.exit(1);
  }

  // ── Pick field ─────────────────────────────────────────────────────────────
  const { fieldId } = await inquirer.prompt([
    {
      type: 'select',
      name: 'fieldId',
      message: `Which Number field tracks time? (project: "${project.title}")`,
      choices: numberFields.map(f => ({ name: f.name, value: f.id })),
      default: existingRepoConfig.fieldId || numberFields[0].id,
    },
  ]);

  const selectedField = numberFields.find(f => f.id === fieldId);

  // ── Save ───────────────────────────────────────────────────────────────────
  const updatedConfig = {
    ...existingConfig,
    token: token.trim(),
    login,
    default: existingConfig.default || repoKey,
    repos: {
      ...existingConfig.repos,
      [repoKey]: {
        owner,
        repo,
        projectNumber: project.number,
        projectId: project.id,
        fieldName: selectedField.name,
        fieldId: selectedField.id,
      },
    },
  };

  // If this is the first repo, set it as default; otherwise ask
  if (!existingConfig.default) {
    updatedConfig.default = repoKey;
  } else if (existingConfig.default !== repoKey) {
    const { setDefault } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'setDefault',
        message: `Set "${repoKey}" as the default repo?`,
        default: false,
      },
    ]);
    if (setDefault) updatedConfig.default = repoKey;
  }

  writeConfig(updatedConfig);

  console.log(`\nConfiguration saved for ${repoKey}.`);
  console.log(`  Project : ${project.title} (#${project.number})`);
  console.log(`  Field   : ${selectedField.name}`);
  if (updatedConfig.default === repoKey) console.log(`  Default : yes`);
  console.log('\nRun `gh-timer start` to begin tracking.');
}
