# Prompt Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Herdr side panel that stores reusable prompts (name + text), with add/edit/delete, favorites on top, search, and click-to-paste into the focused agent.

**Architecture:** One Herdr mod, `prompt-panel`. Pure logic in `prompts.js` (no Herdr imports, tested with node); the view in `main.js` (a gpui-kit `View`), tested with the same Herdr/GPUI stand-in `vcs-panel/tests/ui.test.mjs` uses. Prompts persist as JSON in the mod's `localStorage`.

**Tech Stack:** Herdr mod runtime (`gpui-kit`, `gpui-base`, `herdr`), plain ES modules, node `assert` tests (no dependencies).

**Spec:** `docs/superpowers/specs/2026-12-02-prompt-panel-design.md`

## Global Constraints

- Folder `prompt-panel/`; mod at `prompt-panel/mods/prompt-panel`; `mod.json` = `{ "place": "none", "title": "Prompts" }`.
- Storage: `localStorage` key `prompts`, a JSON array of `{ id, name, text, favorite }`.
- Clicking a prompt **pastes, never sends**: no Enter, never `hc send` (it presses Enter).
- Paste path (confirmed in `~/.config/herdr-app/AGENTS.md`: paste follows keyboard focus): `cx.write_to_clipboard(text)`, then `run("pane.focus", { terminal })` with `terminal = focused()?.terminal`, then `run("terminal.paste")`.
- After a paste: `notify({ title: "Pasted: <name>", level: "success", timeout: 2000 })`.
- Order: favorites first, then the rest; each group by name, case-insensitive (`localeCompare` with `sensitivity: "base"`).
- Search: case-insensitive substring over name and text.
- Delete confirms once in place: the button reads `Sure?` on the first click, deletes on the second.
- Empty library text: `No prompts yet`. Search with no hits: `No matches`.
- Icons: Lucide SVGs in `mods/prompt-panel/icons/`, referenced as `mods/prompt-panel/icons/<name>.svg`.
- License MIT. Code, UI copy and docs in English. Commits: Conventional Commits in Spanish like the repo history, no AI attribution.
- Work on branch `feat/prompt-panel` created from `main`.

## Review Focus

- Corrupt or missing `localStorage["prompts"]` → empty library, no crash (Task 1 test `load_bad_json`).
- Name or text that is only whitespace → Save stays disabled (Task 1 `valid_rejects_blank`, Task 2 `save_disabled_when_blank`).
- Multi-line prompt → clipboard gets the exact text, no added newline (Task 2 `click_pastes_exact_text`).
- Two prompts with the same name → edit/delete touch only the clicked one (Task 1 `same_name_distinct_ids`).
- No focused terminal → no `terminal.paste`; a warning `No terminal to paste into` (Task 2 `no_terminal_warns`).

---

### Task 1: Prompt store logic

**Files:**
- Create: `prompt-panel/mods/prompt-panel/mod.json`
- Create: `prompt-panel/mods/prompt-panel/prompts.js`
- Create: `prompt-panel/tests/prompts.test.mjs`
- Create: `prompt-panel/package.json` (`"type": "module"`, `"test": "node tests/prompts.test.mjs && node tests/ui.test.mjs"`), `prompt-panel/.gitignore` (copy of `vcs-panel/.gitignore`)

**Interfaces:**
- Produces (all pure, return new arrays, never mutate input):
  - `load(storage): Prompt[]` — reads key `prompts`; missing, unparsable or non-array → `[]`.
  - `save(storage, list: Prompt[]): void`
  - `valid(draft: {name, text}): boolean` — both non-empty after `trim()`.
  - `add(list, draft, id: string): Prompt[]` — appends `{ id, name: draft.name.trim(), text: draft.text, favorite: false }`.
  - `update(list, id, draft): Prompt[]` — replaces name (trimmed) and text of that id only.
  - `remove(list, id): Prompt[]`
  - `toggleFavorite(list, id): Prompt[]`
  - `visible(list, query: string): Prompt[]` — filter then sort per Global Constraints.
  - `preview(text): string` — first non-blank line, trimmed.
  - `newId(): string` — `Date.now().toString(36) + Math.random().toString(36).slice(2, 8)`.

- [ ] **Step 1: Create branch** — `git switch -c feat/prompt-panel main`.
- [ ] **Step 2: Write failing tests** in `tests/prompts.test.mjs` (import `../mods/prompt-panel/prompts.js`; storage stub `{ m:{}, getItem(k){return this.m[k] ?? null}, setItem(k,v){this.m[k]=String(v)} }`):
  - `load_bad_json`: `m.prompts = "{nope"` → `[]`; key missing → `[]`; `m.prompts = '{"a":1}'` → `[]`.
  - `save_then_load_roundtrip`: save two prompts, load equals them.
  - `valid_rejects_blank`: `{name:"  ", text:"x"}` false; `{name:"a", text:"\n "}` false; `{name:"a", text:"b"}` true.
  - `add_trims_name_keeps_text`: add `{name:"  Review ", text:"line1\nline2\n"}` with id `"x"` → `{id:"x", name:"Review", text:"line1\nline2\n", favorite:false}`; input array unchanged.
  - `same_name_distinct_ids`: two prompts named `"A"` (ids `"1"`, `"2"`); `update(list,"2",{name:"B",text:"t"})` changes only id 2; `remove(list,"1")` leaves only id 2.
  - `toggle_favorite`: toggles true then back to false for that id only.
  - `visible_orders_favorites_first`: names `["beta","Alpha","gamma"]`, `gamma` favorite → `["gamma","Alpha","beta"]`.
  - `visible_filters_name_and_text`: query `"REVIEW"` matches name `"Code review"` and a prompt whose text contains `"review"`; query `"zzz"` → `[]`; query `""` → all.
  - `preview_first_line`: `"\n  first  \nsecond"` → `"first"`.
- [ ] **Step 3: Run** `node tests/prompts.test.mjs` from `prompt-panel/` → FAIL (module not found).
- [ ] **Step 4: Implement** `prompts.js` with the signatures above; `mod.json` per Global Constraints.
- [ ] **Step 5: Run** `node tests/prompts.test.mjs` → all pass.
- [ ] **Step 6: Commit** — `feat(prompt-panel): añade el almacén de prompts`.

### Task 2: The panel view and click-to-paste

**Files:**
- Create: `prompt-panel/mods/prompt-panel/main.js`
- Create: `prompt-panel/mods/prompt-panel/icons/` — Lucide `plus`, `search`, `star`, `pencil`, `trash`, `x` (+ `LICENSE-lucide.txt` copied from vcs-panel)
- Create: `prompt-panel/tests/ui.test.mjs`

**Interfaces:**
- Consumes: everything from Task 1.
- Produces: `export default class PromptPanel extends View` with `init(_props, cx)` and `render(cx)`. State: `list`, `query`, `form` (`null` | `{ id: string|null }` — null id = new), `hovered`, `armed` (id awaiting `Sure?`). Element ids the test relies on: `add`, `search`, `row-<id>`, `fav-<id>`, `edit-<id>`, `del-<id>`, `form-name`, `form-text`, `save`, `cancel`.

Layout (from the spec): header `Prompts` + `add` button; search `Input` (`InputState`, `on("change")` updates `query`); a scrollable list of rows (star, name, grey `preview(text)`; `edit`/`del` visible on hover or while armed); or, when `form` is set, the form instead of the list: `Input` for name, `Textarea` (`TextareaState`) for text, `Save` (disabled unless `valid`) and `Cancel`. Every list change goes through Task 1 functions and then `save(localStorage, list)`.

- [ ] **Step 1: Write failing tests** in `tests/ui.test.mjs`. Reuse the stand-in from `vcs-panel/tests/ui.test.mjs` lines 15–85 (copy the mod with imports redirected to `_stub.js`, the `el` proxy, `InputState`/`TextareaState` stubs, `localStorage`, `cx` with `write_to_clipboard`, `walk`/`texts`/`byId`/`click`), trimmed to what this mod imports. Tests:
  - `empty_state`: no stored prompts → texts include `No prompts yet`.
  - `add_via_form`: click `add`; set name/text editors' values to `"Review"`/`"Check this"`; click `save` → a `row-*` exists with `Review`; `localStorage.prompts` holds it.
  - `save_disabled_when_blank`: click `add`, name `"  "`, click `save` → nothing stored, form still open.
  - `edit_updates_one`: seed two prompts; click `edit-<id2>`, change name, save → only id2 renamed.
  - `delete_needs_two_clicks`: first click on `del-<id>` → texts include `Sure?`, still stored; second → removed.
  - `favorite_moves_to_top`: seed `a`,`b`; click `fav-<b>` → first row is `b`.
  - `search_filters`: set search value `"zz"` and fire its change handler → `No matches`.
  - `click_pastes_exact_text`: seed text `"line1\nline2"`; click `row-<id>` → `H.clipboard === "line1\nline2"`; `H.runs` equals `[["pane.focus",{terminal:"t1"}],["terminal.paste",undefined]]`; a note `Pasted: <name>`.
  - `no_terminal_warns`: `H.focused = null`; click a row → no `terminal.paste` in `H.runs`; a note with title `No terminal to paste into` and `level: "warning"`.
- [ ] **Step 2: Run** `node tests/ui.test.mjs` → FAIL (no `main.js`).
- [ ] **Step 3: Implement** `main.js` and add the icons. Use `theme()` colors as vcs-panel does; hover via `.on_hover` + `this.hovered`, as `panel.js:450-467`. Clicks on star/edit/delete call `cx.stop_propagation()` so they don't paste.
- [ ] **Step 4: Run** `npm test` in `prompt-panel/` → both suites pass.
- [ ] **Step 5: Install and check in Herdr** — `cp -R mods/prompt-panel ~/.config/herdr-app/mods/` then `herdr-app check ~/.config/herdr-app/mods/prompt-panel` → no errors.
- [ ] **Step 6: Commit** — `feat(prompt-panel): añade el panel con buscador, favoritos y pegado`.

### Task 3: Docs and repo listing

**Files:**
- Create: `prompt-panel/README.md`, `prompt-panel/LICENSE` (MIT, same holder as `vcs-panel/LICENSE`)
- Modify: `README.md` (root) — add `- [prompt-panel](prompt-panel/): a side panel of reusable prompts; click one to paste it into the focused agent.` and MIT to the License paragraph.

- [ ] **Step 1: Write README** — what it does (the Goals list of the spec), that a click pastes but doesn't send and leaves the prompt on the clipboard, Install (`cp -R`, `herdr-app check`), "Use it as a panel" (the layout block `{ "id": "prompts", "type": "block", "content": { "mod": "prompt-panel" } }` inside `panel-body`, and opening it with `herdr-app do layout.select --stack panel-body --child prompts` + `layout.show --id panel`, mirroring vcs-panel's README), where prompts are stored (`localStorage`, no export yet), Development (`npm test`).
- [ ] **Step 2: Verify** links in the root README resolve (`ls prompt-panel/README.md prompt-panel/LICENSE`).
- [ ] **Step 3: Commit** — `docs(prompt-panel): documenta la instalación y el uso`.
