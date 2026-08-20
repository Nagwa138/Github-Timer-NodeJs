import { homedir } from 'os';
import { join } from 'path';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';

export const CONFIG_DIR = join(homedir(), '.gh-timer');
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

export function ensureConfigDir() {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

export function readConfig() {
  if (!existsSync(CONFIG_FILE)) return null;
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export function writeConfig(config) {
  ensureConfigDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8');
}

/**
 * Resolve the active repo config for a command.
 * repoFlag is the value of --repo (e.g. "owner/repo"), or undefined.
 */
export function resolveRepoConfig(config, repoFlag) {
  if (!config) return null;
  const key = repoFlag || config.default;
  if (!key) return null;
  return config.repos?.[key] ? { key, ...config.repos[key] } : null;
}

export function requireConfig(config, repoFlag) {
  if (!config) {
    console.error('No configuration found. Run `gh-timer init` first.');
    process.exit(1);
  }
  const repoConfig = resolveRepoConfig(config, repoFlag);
  if (!repoConfig) {
    const hint = repoFlag
      ? `No config for repo "${repoFlag}". Run \`gh-timer init --repo ${repoFlag}\`.`
      : 'No default repo set. Run `gh-timer init` first.';
    console.error(hint);
    process.exit(1);
  }
  return repoConfig;
}
