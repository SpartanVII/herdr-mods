# agent-resume

A herdr-app mod: after a reboot, Claude Code agents come back on the conversation they were on.

Herdr's core keeps terminals alive while the app is closed, but rebooting or logging out loses
them: each one comes back at the same address as a plain shell (PowerShell) in its last folder.
This mod remembers which Claude conversation runs in each terminal, and on start types
`claude --resume <id>` into the terminals that came back as a shell.

- **What is saved**: per terminal address, the conversation id, its folder and the terminal's
  shell pid, in shared key `agent-resume.claude`.
- **When**: Claude Code writes `~/.claude/sessions/<pid>.json` while it runs and rewrites it on
  `/clear` and `/resume`. The mod watches that folder (no polling, no hooks) and also re-saves
  when a Claude agent starts or ends. The terminal → pid link comes from `hc get` (cached).
- **When it is forgotten**: 60 seconds after its Claude ends. A shutdown can end the terminals
  while Herdr is still running, and forgetting them at once would leave nothing to resume.
- **What comes back**: only terminals whose shell is new (the core lost them). Quitting Claude
  by hand keeps the same shell, so it is not reopened.
- A notification says how many conversations were reopened.

Claude Code only. Codex: see [Future: Codex](#future-codex).

## Install

```bash
M=~/.config/herdr-app/mods/agent-resume
mkdir -p $M && cp mod/mod.json $M/ && cp mod/main.js mod/resume.js $M/
herdr-app check $M
herdr-app do mod.open --name agent-resume
```

Copy `mod.json` first: if Herdr sees `main.js` without it, it docks the mod into the layout
as a 320 px side block. If that happened, remove the block whose `content.mod` is
`agent-resume` from `~/.config/herdr-app/layouts/<layout>.json`.

The last command starts the listener once: a hidden 2x2 px window, kept across restarts. Like
image-paste, it's kept per layout: run it once in each layout you use.

## Tests

```bash
npm test
```

## Future: Codex

Not done yet. Codex writes no file per process, so the link has to be guessed:

- Its sessions are `~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl`; the first line is
  `session_meta` with `id`, `cwd` and `timestamp`.
- Match a Codex terminal (`foreground` from `hc get`) to the newest rollout with the same `cwd`
  started near the process; with two Codex in one folder, also by the pane title (Codex puts
  the thread name in it, see project-dock's `session.js`).
- Resume with `codex resume <id>`.
- A Codex hook (`~/.codex/hooks.json`) that writes `HC_TERMINAL_ID` → session id would make it
  exact, at the cost of a second piece to install.
