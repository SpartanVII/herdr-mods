# Prompts for Herdr

A side panel for the [Herdr](https://herdr.dev) desktop app that keeps the
prompts you reuse. Click one and it is pasted into the agent you're working
with, ready for you to review and send.

## What it does

- **Prompts with a name and a text.** The name is what the list shows; under
  it, in grey, the first line of the prompt.
- **Add, edit, delete.** **+** in the header opens a form with the name and the
  prompt. Save is greyed out until both have something in them. Hover a prompt
  to get ✎ (edit) and 🗑 (delete). Delete asks once more in place: the button
  turns into *Sure?*, and a second click within 3 seconds deletes.
- **Favorites.** The star on each prompt marks it. Favorites are listed at the
  top; inside each group, prompts are sorted by name.
- **Search.** The box above the list filters by name and by text as you type,
  ignoring case.
- **Click to paste.** Clicking a prompt pastes it into the focused terminal,
  the one your agent runs in. It is **never sent**: no Enter is pressed, so you
  can edit it first. With no terminal focused nothing is pasted and a
  notification says so.

Keys in the form: Enter in the name moves to the prompt, ⌘↩ / Ctrl+Enter in the
prompt saves, Esc cancels.

## What it runs and stores

- Pasting goes through the clipboard: the prompt is written to it, the keyboard
  is moved back to the focused terminal (`pane.focus`), then Herdr's
  `terminal.paste` runs. **The prompt stays on your clipboard afterwards.**
- The prompts live in the mod's own `localStorage` (key `prompts`), the same
  on every space and project. There's no export or import yet.
- It runs no programs, reads no files and reaches no network.

## Install

From this folder (`prompt-panel/`):

```sh
cp -R mods/prompt-panel ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/prompt-panel
```

### Put it beside Files and Changes

Herdr's right-hand panel is the `panel-body` stack in each layout file
(`~/.config/herdr-app/layouts/*.json`). Add this block to its `children`,
next to the `files` and `changes` blocks:

```json
{ "id": "prompts", "type": "block", "content": { "mod": "prompt-panel" } }
```

Herdr reloads the layout within a second. Herdr's own `main` layout is
read-only (it's restored on every start): clone it first with
`herdr-app do layout.clone '{"name":"main","as":"my-main"}'` and edit the
clone.

Then open it with:

```sh
herdr-app do layout.select --stack panel-body --child prompts
herdr-app do layout.show --id panel
```

Herdr's tab bar draws only the Files and Changes buttons, so this panel
doesn't get a button of its own there.

### Or open it as a pane

```sh
herdr-app do pane.split '{"direction":"right","mod":"prompt-panel"}'
```

As a pane it takes the focus when you click it, so it pastes into the terminal
you were in last.

## Development

```sh
npm test   # node tests/prompts.test.mjs && node tests/ui.test.mjs
```

- `prompts.test.mjs` covers the store: loading bad data, add, edit, delete,
  favorites, the order and the search.
- `ui.test.mjs` renders the panel under node with a small stand-in for Herdr
  and GPUI (after vcs-panel's), and clicks through the form, favorites,
  search, delete and the paste.

Neither needs Herdr. While editing, copy the folder over the installed one:

```sh
cp -R mods/prompt-panel ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/prompt-panel
```

| File | What's in it |
|---|---|
| `prompts.js` | The list's logic: load and save, add, edit, delete, favorites, search and order. No Herdr imports. |
| `main.js` | The panel: the list, the search box, the form and the paste. |

## Credits

Icons are [Lucide](https://lucide.dev), ISC License (see
`mods/prompt-panel/icons/LICENSE-lucide.txt`).

## License

MIT, see [LICENSE](LICENSE).
