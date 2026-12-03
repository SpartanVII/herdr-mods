// Renders the panel under node with a small stand-in for Herdr and GPUI, and
// clicks through it: the form, favorites, search, delete and the paste.
// The stand-in follows vcs-panel's tests/ui.test.mjs.
// Run: node tests/ui.test.mjs
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const modDir = join(dirname(fileURLToPath(import.meta.url)), "../mods/prompt-panel");
const base = mkdtempSync(join(tmpdir(), "herdr-prompt-panel-ui-"));
process.on("exit", () => rmSync(base, { recursive: true, force: true }));

// Copy the mod with its runtime imports pointed at one stub module.
const lib = join(base, "mod");
mkdirSync(lib);
writeFileSync(join(lib, "package.json"), "{\"type\": \"module\"}");
for (const f of readdirSync(modDir).filter((f) => f.endsWith(".js")))
  writeFileSync(join(lib, f), readFileSync(join(modDir, f), "utf8").replace(/from "(gpui-kit|gpui-base|herdr)"/g, 'from "./_stub.js"'));
writeFileSync(join(lib, "_stub.js"), `
const H = globalThis.__herdr;
// Every element records its children, handlers and style calls; any builder call chains.
function el(kind) {
  const node = { kind, kids: [], handlers: {}, props: {} };
  const proxy = new Proxy(node, { get(t, k) {
    if (Object.prototype.hasOwnProperty.call(t, k)) return t[k];
    if (k === "then") return undefined;
    if (k === "child") return (c) => { t.kids.push(c); return proxy; };
    if (k === "children") return (cs) => { t.kids.push(...cs); return proxy; };
    if (k === "when") return (b, f) => (b ? f(proxy) ?? proxy : proxy);
    return (...a) => {
      if (k === "id") t.id = a[0];
      if (k.startsWith("on_")) t.handlers[k.slice(3)] = a.at(-1);
      if (k === "hover") a[0](proxy);
      t.props[k] = a;
      return proxy;
    };
  } });
  return proxy;
}
export class View {}
export const div = () => el("div"), svg = (p) => { const e = el("svg"); e.props.path = [p]; return e; };
export const v_flex = () => el("v"), h_flex = () => el("h");
const state = (o = {}) => ({ v: o.value ?? "", h: {}, value() { return this.v; }, set_value(v) { this.v = v; }, on(ev, fn) { this.h[ev] = fn; return true; }, focus() {}, blur() {} });
export const InputState = { new: state }, TextareaState = { new: state };
export const Input = { new: (s) => { const e = el("input"); e.state = s; return e; } }, Textarea = { new: (s) => { const e = el("textarea"); e.state = s; return e; } };
export const theme = () => new Proxy({}, { get: (_t, k) => "#" + String(k).padEnd(6, "0").slice(0, 6) });
export const focused = () => H.focused, panes = () => H.panes;
export const run = (name, args) => { H.runs.push([name, args]); return null; };
export const notify = (n) => { H.notes.push(n); return ""; };
`);

globalThis.localStorage = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
const H = globalThis.__herdr = { panes: [{ pane: "p1", terminal: "t1" }], focused: null, runs: [], notes: [], clipboard: null };
const cx = { notify() {}, stop_propagation() {}, write_to_clipboard(t) { H.clipboard = t; }, timer: { after() {} } };

const walk = (node, out = []) => {
  if (node && typeof node === "object" && node.kids) { out.push(node); for (const c of node.kids) walk(c, out); }
  return out;
};
const texts = (tree) => walk(tree).flatMap((n) => n.kids.filter((c) => typeof c === "string"));
const byId = (tree, id) => walk(tree).find((n) => n.id === id);
const rowIds = (tree) => walk(tree).filter((n) => typeof n.id === "string" && n.id.startsWith("row-")).map((n) => n.id.slice(4));
const click = (tree, id) => { const n = byId(tree, id); assert.ok(n, `no element #${id}`); n.handlers.click({}, cx); };
const type = (state, value) => { state.set_value(value); state.h.change?.({}, cx); };
const stored = () => JSON.parse(localStorage.m.prompts ?? "[]");

const { default: PromptPanel } = await import(pathToFileURL(join(lib, "main.js")).href);

// A fresh panel over the given stored prompts.
function open(prompts) {
  if (prompts) localStorage.m.prompts = JSON.stringify(prompts); else delete localStorage.m.prompts;
  H.focused = { space: "sp1", tab: "tb1", pane: "p1", terminal: "t1" };
  H.runs = []; H.notes = []; H.clipboard = null;
  const panel = new PromptPanel();
  panel.init({}, cx);
  return panel;
}
const p = (id, name, text = "t", favorite = false) => ({ id, name, text, favorite });
// Hover a row so its edit and delete buttons draw.
const hover = (panel, id) => { byId(panel.render(cx), `row-${id}`).handlers.hover(true, cx); return panel.render(cx); };

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

test("empty_state", () => {
  const panel = open();
  assert.ok(texts(panel.render(cx)).includes("No prompts yet"));
});

test("add_via_form", () => {
  const panel = open();
  click(panel.render(cx), "add");
  assert.ok(byId(panel.render(cx), "form-name"));
  type(panel.name, "Review"); type(panel.text, "Check this");
  click(panel.render(cx), "save");
  const tree = panel.render(cx);
  assert.equal(rowIds(tree).length, 1);
  assert.ok(texts(tree).includes("Review"));
  assert.deepEqual(stored().map((x) => [x.name, x.text]), [["Review", "Check this"]]);
});

test("save_disabled_when_blank", () => {
  const panel = open();
  click(panel.render(cx), "add");
  type(panel.name, "  "); type(panel.text, "x");
  click(panel.render(cx), "save");
  assert.deepEqual(stored(), []);
  assert.ok(byId(panel.render(cx), "form-name"), "the form stays open");
});

test("cancel_keeps_list", () => {
  const panel = open([p("1", "A")]);
  click(panel.render(cx), "add");
  type(panel.name, "B"); type(panel.text, "b");
  click(panel.render(cx), "cancel");
  assert.deepEqual(rowIds(panel.render(cx)), ["1"]);
  assert.equal(stored().length, 1);
});

test("edit_updates_one", () => {
  const panel = open([p("1", "Same"), p("2", "Same")]);
  click(hover(panel, "2"), "edit-2");
  assert.equal(panel.name.value(), "Same");
  type(panel.name, "Renamed");
  click(panel.render(cx), "save");
  assert.deepEqual(stored().map((x) => [x.id, x.name]), [["1", "Same"], ["2", "Renamed"]]);
});

test("delete_needs_two_clicks", () => {
  const panel = open([p("1", "A")]);
  click(hover(panel, "1"), "del-1");
  assert.ok(texts(panel.render(cx)).includes("Sure?"));
  assert.equal(stored().length, 1);
  click(panel.render(cx), "del-1");
  assert.deepEqual(stored(), []);
  assert.ok(texts(panel.render(cx)).includes("No prompts yet"));
});

test("favorite_moves_to_top", () => {
  const panel = open([p("a", "a"), p("b", "b")]);
  assert.deepEqual(rowIds(panel.render(cx)), ["a", "b"]);
  click(panel.render(cx), "fav-b");
  assert.deepEqual(rowIds(panel.render(cx)), ["b", "a"]);
  assert.equal(stored().find((x) => x.id === "b").favorite, true);
  assert.equal(H.runs.length, 0, "starring doesn't paste");
});

test("search_filters", () => {
  const panel = open([p("1", "Code review"), p("2", "Tests")]);
  type(panel.search, "REVIEW");
  assert.deepEqual(rowIds(panel.render(cx)), ["1"]);
  type(panel.search, "zz");
  const tree = panel.render(cx);
  assert.ok(texts(tree).includes("No matches"));
  assert.ok(!texts(tree).includes("No prompts yet"));
});

test("click_pastes_exact_text", () => {
  const panel = open([p("1", "Two lines", "line1\nline2")]);
  click(panel.render(cx), "row-1");
  assert.equal(H.clipboard, "line1\nline2");
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "t1" }], ["terminal.paste", undefined]]);
  assert.ok(H.notes.some((n) => n.title === "Pasted: Two lines"));
});

test("no_terminal_warns", () => {
  const panel = open([p("1", "A", "text")]);
  H.focused = null;
  click(panel.render(cx), "row-1");
  assert.ok(!H.runs.some(([name]) => name === "terminal.paste"));
  assert.ok(H.notes.some((n) => n.title === "No terminal to paste into" && n.level === "warning"));
});
test("pane_mode_uses_last_terminal", () => {
  const panel = open([p("1", "A", "text")]);
  panel.render(cx);
  H.focused = { space: "sp1", tab: "tb1", pane: "p2", terminal: null };
  click(panel.render(cx), "row-1");
  assert.deepEqual(H.runs, [["pane.focus", { terminal: "t1" }], ["terminal.paste", undefined]]);
});

test("closed_terminal_not_reused", () => {
  const panel = open([p("1", "A", "text")]);
  panel.render(cx);
  H.focused = { space: "sp1", tab: "tb1", pane: "p2", terminal: null };
  const saved = H.panes; H.panes = [];
  try {
    click(panel.render(cx), "row-1");
    assert.ok(!H.runs.some(([name]) => name === "terminal.paste"));
  } finally { H.panes = saved; }
});

console.log(`${passed} passed`);
