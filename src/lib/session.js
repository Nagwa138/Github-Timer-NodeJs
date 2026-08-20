import { join } from 'path';
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'fs';
import { CONFIG_DIR, ensureConfigDir } from './config.js';

const SESSION_FILE = join(CONFIG_DIR, 'session.json');

export function readSession() {
  if (!existsSync(SESSION_FILE)) return null;
  try {
    return JSON.parse(readFileSync(SESSION_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export function writeSession(session) {
  ensureConfigDir();
  writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2), 'utf8');
}

export function clearSession() {
  if (existsSync(SESSION_FILE)) {
    unlinkSync(SESSION_FILE);
  }
}

export function elapsedMs(session) {
  return Date.now() - session.startTime;
}

export function elapsedHours(session) {
  return elapsedMs(session) / 3_600_000;
}
