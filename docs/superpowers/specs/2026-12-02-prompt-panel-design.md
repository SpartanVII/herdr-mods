# Prompt Panel — design

## Intent

A side panel in Herdr, like Files or Changes, that holds a library of reusable
prompts. Clicking a prompt pastes it into the agent you are working with, so a
prompt you use often is one click away instead of retyped.

## Goals

- Each prompt has a **name** and the **prompt text**.
- Add, edit and delete prompts.
- Mark prompts as **favorites**; favorites are listed at the very top.
- A **search box** that filters the list.
- Clicking a prompt pastes its text into the focused terminal (the agent).
  It is **only pasted, never sent**: no Enter is pressed.

## Non-goals

- Sending the prompt automatically.
- Export/import, editing prompts outside the panel, syncing across machines
  (possible later).
- Per-project prompts: the library is the same everywhere.
- Variables or templates inside prompts.

## Anti-goals

- Losing prompts on a Herdr update or panel reload.
- A click that sends text the user did not mean to send.

## Constraints

- Herdr mod API as used by the other mods in this repo: `gpui-kit`,
  `gpui-base` (`InputState`, `Input`), `herdr` (`run`, `notify`, `props`).
- Pasting reuses the path `image-paste` already uses: put the text on the
  clipboard (`cx.write_to_clipboard`), then `run("terminal.paste")`.
  Side effect: the clipboard holds the prompt afterwards.
- Activated per layout, the same way `vcs-panel` is (a block in `panel-body`).

## Approaches

1. **Mod `localStorage`** — chosen. Same storage `project-dock` uses; no file
   I/O. Prompts live inside Herdr's storage, so they cannot be edited by hand
   or carried to another machine without a future export.
2. **A JSON file** (`~/.config/herdr-app/prompts.json`) — rejected for now:
   editable and syncable, but needs a file-write API not yet confirmed in
   Herdr and handling of outside edits while the panel is open.

## Design

Location: `prompt-panel/` at the repo root, mod at
`prompt-panel/mods/prompt-panel` (`mod.json`: `place: "none"`,
`title: "Prompts"`), with README, LICENSE (MIT), `package.json` and tests,
mirroring `vcs-panel/`.

Files:
- `prompts.js` — pure logic, no Herdr imports, testable with node: the data
  model `{ id, name, text, favorite, createdAt }`, add/update/remove/toggle,
  load/save (JSON in `localStorage` under `prompts`), and `visible(list, query)`
  which filters and sorts.
- `main.js` — the panel view.

Panel:

```
┌ Prompts ──────────────── [+] ┐
│ 🔍 Search…                    │
│ ★ Code review          ✎ 🗑 │
│ ★ Explain this file    ✎ 🗑 │
│ ☆ Write tests          ✎ 🗑 │
│ ☆ Commit message       ✎ 🗑 │
└───────────────────────────────┘
```

- Rows show the name and the first line of the text in grey. Click a row →
  paste. The star toggles favorite; ✎ and 🗑 show on hover.
- Order: favorites first, then the rest; alphabetical by name inside each
  group (case-insensitive).
- Search matches name and text, case-insensitive, as you type.
- **+** or ✎ replaces the list with a form: Name (one line), Prompt
  (multi-line), Save / Cancel. Save is disabled while name or text is empty.
- Delete asks once in place: the button turns into *Sure?*, as in vcs-panel.
- After a paste, a short notification "Pasted: <name>". With no terminal
  focused, Herdr's own paste behaviour applies (nothing to paste into).
- Empty library: a line "No prompts yet" and the + button.

## Left to the builder

- Exact styling, icons (Lucide, as the other mods), spacing.
- How hover actions are drawn with gpui-kit.
- Test harness for the view (vcs-panel's `ui.test.mjs` stand-in is the model).
