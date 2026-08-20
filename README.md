# gh-timer

A CLI tool that tracks time spent on GitHub issues and logs it to a [GitHub Projects v2](https://docs.github.com/en/issues/planning-and-tracking-with-projects) Number field. Run it from the terminal or open the built-in browser UI.

## Requirements

- Node.js 18+
- A GitHub Personal Access Token

## Installation

```bash
npm install
npm link
```

`npm link` registers `gh-timer` as a global command so you can run it from any directory.

---

## Setup

### 1. Create a GitHub Personal Access Token

Go to **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)** and generate a token with these scopes:

| Scope | Purpose |
|---|---|
| `repo` | Read issues, branches, and repo metadata |
| `project` | Read and write GitHub Projects v2 fields |

> **Security note:** `gh-timer` stores your token in `~/.gh-timer/config.json` in plain text.  
> Never commit this file. Add `~/.gh-timer/` to your global gitignore.

### 2. Add a Number field to your GitHub Project

In your GitHub Project (v2), add a **Number** field — for example "Time Tracked" or "Hours". This is the field where logged hours accumulate.

### 3. Run init

```bash
gh-timer init
```

You will be prompted for:

1. Your GitHub Personal Access Token
2. The repository (`owner/repo`)
3. Which GitHub Project to use (shown as a list — no need to type a number)
4. Which Number field to log time into

To configure a second repo without changing the default:

```bash
gh-timer init --repo myorg/other-repo
```

---

## CLI Commands

### `gh-timer start`

Fetches open issues assigned to you and starts a timer on the one you pick.

```bash
gh-timer start
gh-timer start --repo myorg/backend
```

If no issues are assigned to you, it offers to show all open issues in the repo instead.

---

### `gh-timer status`

Prints the currently running issue and elapsed time.

```
Timer running: #42 "Improve search performance"
  Elapsed : 1h 23m
  Repo    : myorg/backend
  Started : 8/20/2026, 9:00:00 AM
```

---

### `gh-timer stop`

Stops the timer and logs the elapsed hours to your GitHub Project.

It reads the current value of the Number field, adds the session hours, and writes the new total back.

```
── Session logged ──────────────────────────────
  Issue    : #42 "Improve search performance"
  Duration : 1h 23m (1.38h)
  Time Tracked: 3h → 4.38h
```

---

### `gh-timer cancel`

Discards the current session without logging anything to GitHub. Asks for confirmation if more than 3 minutes have elapsed.

---

### `gh-timer ui`

Opens a browser-based timer UI at `http://localhost:7777`.

```bash
gh-timer ui
```

If the browser does not open automatically, navigate to the URL manually. Press `Ctrl+C` in the terminal to stop the server.

---

## Browser UI

The UI has three tabs:

**Timer**
- Live ticking clock for the active session
- Start a new timer by picking an issue from the dropdown
- Stop & Log or Cancel buttons
- **Adjust start time** — backdate the session if you forgot to start it on time
- **+/− Time** — add or subtract minutes from the running elapsed time
- **Log directly** — enter hours and log to a project field without starting a session

**Issues**
- Filter by: assigned to me / all open issues
- Filter by label
- Start a timer directly from any issue in the list
- Create a new issue (title, body, labels, assignees)

**Pull Requests**
- Browse all open PRs with head → base branch info
- Create a new PR (title, body, branch selection, draft toggle)
- Open any PR directly on GitHub

The UI polls every 2.5 seconds so CLI commands (`gh-timer stop`, `gh-timer cancel`) are reflected in the browser automatically, and vice versa.

---

## Multiple Repos

All commands accept `--repo owner/repo` to override the default:

```bash
gh-timer start --repo myorg/backend
gh-timer stop  --repo myorg/backend
```

Run `gh-timer init --repo owner/repo` once per repo to register it. The browser UI shows a dropdown of all configured repos in the header.

---

## Config and session files

```
~/.gh-timer/config.json   ← token, all repo configs, project and field IDs
~/.gh-timer/session.json  ← active timer state (deleted on stop/cancel)
```

---

## Debugging

Set `GH_TIMER_DEBUG=1` to print full stack traces on errors:

```bash
GH_TIMER_DEBUG=1 gh-timer stop
```
