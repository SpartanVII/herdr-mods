# project-dock

A herdr-app sidebar where a **project and its space are one thing**.

- Projects are folders kept in the list. Closing every terminal of a project's space
  leaves the project there, dimmed, ready to start again.
- A project with one open space shows that space's agents and plain terminals right
  under it; a click on the project shows its space, the chevron folds it.
- That list goes by tab, in the tab bar's order: a split tab is a **Group** row (its
  name when it has one) with one icon per program in it and its panes under it. Its
  chevron folds them, its X closes the whole tab (twice, as any X), and right-click
  has Rename… (the tab's name) and Close. Drag a row (or a group) onto another to
  move its tab there.
- An **X** (on hover) on an agent's or terminal's row closes it on a second click
  within 3 seconds (the row then reads "Click × again to close"), so a stray click
  doesn't end any work.
- Closing the last agent or terminal of a project closes its space without Herdr's
  confirmation: the project stays in the list, so nothing is lost.
- Agents are named by their conversation, as the Agents list names them; the program
  shows as the icon and in the tooltip.
- Right-click an agent or terminal: the same menu as right-clicking inside it
  (`dock-menu`): **Rename** (its own dialog; sets Herdr's pane name, shown here in
  place of the conversation's; empty goes back to it), Split right, Split down, Zoom,
  where right-clicks go, Send back (a kept sub-agent) and **Close pane**.
- `dock-menu/` is Herdr's terminal right-click menu (the shipped `menu` mod, cloned)
  with its **Rename** opening the same dialog, so renaming from a pane shows the
  current name too, and its **Close pane** closing the space unasked when it's the last
  pane, as the sidebar's X does.
- There is no "new space" button: only projects (the folder-plus button adds one).
- **+** (on hover) starts the default agent: a new tab in the project's open space,
  or a new space named after the project in its folder when none is open.
- **▾** lists the installed agents and a plain terminal: a click starts one, the star
  makes it this project's default. "Make … the default everywhere" sets the global one.
- The default agent is `claude` until changed (shared key `project-dock.agent`).
- **Saved conversations** (Claude Code only): right-click a Claude agent (its row or
  inside its terminal) → **Save conversation**. It goes under its project, in a
  **Saved** group shown first and folded until opened. A click reopens it in a new
  terminal (`claude --resume <id>` in the conversation's folder: a tab in the
  project's open space, else a new space), also from a closed project. Right-click
  has Rename… (empty: the conversation's name again) and Remove; the X removes it on
  a second click. The id and folder come from `~/.claude/sessions/<pid>.json` when
  saving; they are kept in the project's entry (`saved`). Claude Code deletes
  conversations after 30 days without activity, so an entry is dropped 30 days after
  it was saved or last reopened from here. Agents on this computer only.
- The installed agents are detected when the sidebar starts and every 5 minutes, and
  kept in shared key `project-dock.known`, so + and ▾ start them at once.
- Right-click a project: New agent here, Choose agent…, Edit project…, Remove project.
- Projects stored under the older key `paddock.projects` are read until this mod saves
  its own list (`project-dock.projects`).

## Install

```bash
M=~/.config/herdr-app/mods/project-dock
mkdir -p $M && cp -R mod/. $M/
herdr-app check $M
herdr-app do layout.clone '{"name":"main","as":"Projects"}'
```

In `~/.config/herdr-app/layouts/Projects.json`, set the `content` of the block whose `id` is
`spaces` to `{ "mod": "project-dock" }`.

Also install `dock-menu` (the rows' right-click menu needs it) and, for the terminal
right-click menu's Rename, add
`"terminal_menu": "dock-menu"` at the root of that layout:

```bash
M=~/.config/herdr-app/mods/dock-menu
mkdir -p $M && cp dock-menu/main.js dock-menu/mod.json $M/
herdr-app check $M
```

To go back: `herdr-app do layout.switch '{"name":"main"}'`.

## Tests

```bash
npm test
```
