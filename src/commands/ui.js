import http from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import { readConfig } from '../lib/config.js';
import { readSession, writeSession, clearSession, elapsedMs, elapsedHours } from '../lib/session.js';
import {
  makeGraphql, findProjectItem, updateTimeField,
  fetchIssuesForUI, listLabels, listBranches,
  listOpenPRs, createIssue, createPullRequest,
} from '../lib/github.js';
import { roundHours, formatDuration } from '../lib/format.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = 7777;

function reply(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  return new Promise(resolve => {
    let raw = '';
    req.on('data', c => (raw += c));
    req.on('end', () => { try { resolve(JSON.parse(raw)); } catch { resolve({}); } });
  });
}

function rc(config, repoKey) {
  const key = repoKey || config.default;
  const cfg = config.repos?.[key];
  return cfg ? { key, ...cfg } : null;
}

export async function uiCommand() {
  const config = readConfig();
  if (!config) {
    console.error('No configuration found. Run `gh-timer init` first.');
    process.exitCode = 1;
    return;
  }

  const HTML = join(__dirname, '../ui/index.html');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    try {
      // ── Static ────────────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(readFileSync(HTML, 'utf8'));
        return;
      }

      // ── GET /api/repos ─────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/repos') {
        return reply(res, 200, Object.entries(config.repos || {}).map(([key, r]) => ({
          key,
          isDefault: key === config.default,
          projectNumber: r.projectNumber,
        })));
      }

      // ── GET /api/status ────────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/status') {
        const s = readSession();
        if (!s) return reply(res, 200, { running: false });
        return reply(res, 200, {
          running: true, issueNumber: s.issueNumber,
          issueTitle: s.issueTitle, repoKey: s.repoKey, startTime: s.startTime,
        });
      }

      // ── GET /api/issues?repo=&assignee=me|all&label= ───────────────────
      if (req.method === 'GET' && url.pathname === '/api/issues') {
        const repo = rc(config, url.searchParams.get('repo'));
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        const extra = {};
        if (url.searchParams.get('assignee') !== 'all') extra.assignee = config.login;
        const label = url.searchParams.get('label');
        if (label) extra.labels = label;
        return reply(res, 200, await fetchIssuesForUI(config.token, repo.owner, repo.repo, extra));
      }

      // ── GET /api/labels?repo= ──────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/labels') {
        const repo = rc(config, url.searchParams.get('repo'));
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        return reply(res, 200, await listLabels(config.token, repo.owner, repo.repo));
      }

      // ── GET /api/branches?repo= ────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/branches') {
        const repo = rc(config, url.searchParams.get('repo'));
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        return reply(res, 200, await listBranches(config.token, repo.owner, repo.repo));
      }

      // ── GET /api/prs?repo= ─────────────────────────────────────────────
      if (req.method === 'GET' && url.pathname === '/api/prs') {
        const repo = rc(config, url.searchParams.get('repo'));
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        return reply(res, 200, await listOpenPRs(config.token, repo.owner, repo.repo));
      }

      // ── POST /api/start ────────────────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/start') {
        const { issueNumber, issueTitle, repoKey } = await readBody(req);
        writeSession({ issueNumber, issueTitle, startTime: Date.now(), repoKey });
        return reply(res, 200, { ok: true });
      }

      // ── POST /api/stop ─────────────────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/stop') {
        const s = readSession();
        if (!s) return reply(res, 400, { error: 'No timer running.' });
        const repo = rc(config, s.repoKey);
        if (!repo) return reply(res, 400, { error: 'Repo config not found.' });
        const ms = elapsedMs(s);
        const hours = roundHours(elapsedHours(s));
        const gql = makeGraphql(config.token);
        const item = await findProjectItem(gql, repo.projectId, s.issueNumber, repo.fieldId);
        if (!item) return reply(res, 400, {
          error: `Issue #${s.issueNumber} is not in the project. Add it in GitHub first.`,
        });
        const newValue = roundHours(item.currentValue + hours);
        await updateTimeField(gql, repo.projectId, item.itemId, repo.fieldId, newValue);
        clearSession();
        return reply(res, 200, {
          ok: true, issueNumber: s.issueNumber, issueTitle: s.issueTitle,
          duration: formatDuration(ms), hours,
          fieldName: repo.fieldName, previousValue: item.currentValue, newValue,
        });
      }

      // ── POST /api/cancel ───────────────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/cancel') {
        clearSession();
        return reply(res, 200, { ok: true });
      }

      // ── POST /api/adjust ───────────────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/adjust') {
        const s = readSession();
        if (!s) return reply(res, 400, { error: 'No timer running.' });
        const { minutesAgo, addMinutes } = await readBody(req);
        if (minutesAgo !== undefined) s.startTime = Date.now() - minutesAgo * 60_000;
        else if (addMinutes !== undefined) s.startTime -= addMinutes * 60_000;
        writeSession(s);
        return reply(res, 200, { ok: true, startTime: s.startTime });
      }

      // ── POST /api/log ──────────────────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/log') {
        const body = await readBody(req);
        const repo = rc(config, body.repoKey);
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        const gql = makeGraphql(config.token);
        const item = await findProjectItem(gql, repo.projectId, body.issueNumber, repo.fieldId);
        if (!item) return reply(res, 400, {
          error: `Issue #${body.issueNumber} is not in the project.`,
        });
        const newValue = roundHours(item.currentValue + body.hours);
        await updateTimeField(gql, repo.projectId, item.itemId, repo.fieldId, newValue);
        return reply(res, 200, {
          ok: true, fieldName: repo.fieldName,
          previousValue: item.currentValue, newValue,
        });
      }

      // ── POST /api/issues (create) ──────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/issues') {
        const body = await readBody(req);
        const repo = rc(config, body.repoKey);
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        return reply(res, 200, await createIssue(config.token, repo.owner, repo.repo, body));
      }

      // ── POST /api/prs (create) ─────────────────────────────────────────
      if (req.method === 'POST' && url.pathname === '/api/prs') {
        const body = await readBody(req);
        const repo = rc(config, body.repoKey);
        if (!repo) return reply(res, 400, { error: 'Repo not configured.' });
        return reply(res, 200, await createPullRequest(config.token, repo.owner, repo.repo, body));
      }

      res.writeHead(404); res.end('Not found');
    } catch (err) {
      const msg = err.errors?.map(e => e.message).join('; ') || err.message;
      reply(res, 500, { error: msg });
    }
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} already in use. If UI is running, go to http://localhost:${PORT}`);
    } else {
      console.error(`Server error: ${err.message}`);
    }
    process.exitCode = 1;
  });

  server.listen(PORT, '127.0.0.1', () => {
    const url = `http://localhost:${PORT}`;
    console.log(`\ngh-timer UI running.\n\n  → ${url}\n\nCtrl+C to stop.\n`);
    openBrowser(url);
  });

  process.on('SIGINT', () => { console.log('\nStopped.'); server.close(); });
}

function openBrowser(url) {
  let cmd;
  if (process.platform === 'win32') cmd = `start "" "${url}"`;
  else if (process.platform === 'darwin') cmd = `open "${url}"`;
  else cmd = `xdg-open "${url}"`;
  exec(cmd, { shell: true }, (err) => {
    if (err) console.log('(Could not open browser — paste the URL above manually.)');
  });
}
