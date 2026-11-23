# smart-sessions

Maintains an LLM-generated one-line session summary as the session name, so active sessions and `/resume` entries show current work instead of only the first prompt.

## Upstream

- Source: https://github.com/pasky/pi-session-summary
- Version: 1.0.1
- Commit: 49902da5f42bd3c6d8954bbcf4d8bebeb220ed4b
- License: MIT
- Adapted: lives at `extensions/smart-sessions/`; notifications use the Pi-supported `info` level instead of upstream `success`.

## Terminal-host Titles

Inside herdr-app, the existing summary request also generates a separate meaningful title; the Pi session summary stays independent. Titles use `[w] ` followed by at most four words, counting whitespace and hyphens as separators.

Each session names its own herdr-app pane `[w] <title>`, so agents sharing a tab stay distinct. Person-set pane names are left untouched, and tab names are never changed. When the session ends (quit, `/new`, `/resume`, `/fork`; not `/reload`), a name this process wrote is cleared only if it still starts with `[w] `. A name left by a hard kill can be replaced by the pane's next session.

Updates follow the existing summary timing and debounce, not startup. [herdr.ts](herdr.ts) uses [shared host selection](../lib/pane-host.ts) and resolves the pane matching `$HC_TERMINAL_ID`; [index.ts](index.ts) owns the shared summary request. Without herdr-app, the pane title is skipped without a terminal-label fallback. Outside supported hosts, summaries follow the plain one-line path.

## Entry Points

- `/summary:update` forces an update; `/summary:settings`, `/summary:clear`, and `/summary:cost` manage settings, the name, and usage. [index.ts](index.ts) registers them.
- Summaries and the `/summary:*` commands run only in terminal sessions; RPC clients such as T3 Code own their thread titles.

## Settings / Configuration

Global config: `~/.pi/agent/session-summary.json`.
Project override: `.pi/session-summary.json`.

When `provider` or `model` is blank, the `smart-sessions.summary` role from `tool_models.json` selects the model. [index.ts](index.ts) defines the remaining keys and defaults.
