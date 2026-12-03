// The prompt store's pure logic, under node. Run: node tests/prompts.test.mjs
import assert from "node:assert/strict";
import { load, save, valid, add, update, remove, toggleFavorite, visible, preview, newId } from "../mods/prompt-panel/prompts.js";

const storage = () => ({ m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } });
const p = (id, name, text = "t", favorite = false) => ({ id, name, text, favorite });

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

test("load_bad_json", () => {
  const s = storage();
  assert.deepEqual(load(s), []);
  s.m.prompts = "{nope";
  assert.deepEqual(load(s), []);
  s.m.prompts = '{"a":1}';
  assert.deepEqual(load(s), []);
});

test("load_drops_malformed", () => {
  const s = storage();
  s.m.prompts = JSON.stringify([null, {}, "x", { id: "1", name: "A", text: "t", favorite: true }, { id: 2, name: "B", text: "t" }, { id: "3", name: "C" }]);
  assert.deepEqual(load(s), [{ id: "1", name: "A", text: "t", favorite: true }]);
});

test("save_then_load_roundtrip", () => {
  const s = storage(), list = [p("1", "A", "x\ny", true), p("2", "B")];
  save(s, list);
  assert.deepEqual(load(s), list);
});

test("valid_rejects_blank", () => {
  assert.equal(valid({ name: "  ", text: "x" }), false);
  assert.equal(valid({ name: "a", text: "\n " }), false);
  assert.equal(valid({ name: "a", text: "b" }), true);
});

test("add_trims_name_keeps_text", () => {
  const list = [];
  const out = add(list, { name: "  Review ", text: "line1\nline2\n" }, "x");
  assert.deepEqual(out, [{ id: "x", name: "Review", text: "line1\nline2\n", favorite: false }]);
  assert.deepEqual(list, []);
});

test("same_name_distinct_ids", () => {
  const list = [p("1", "A"), p("2", "A")];
  const up = update(list, "2", { name: " B ", text: "t2" });
  assert.deepEqual(up, [p("1", "A"), p("2", "B", "t2")]);
  assert.deepEqual(list, [p("1", "A"), p("2", "A")]);
  assert.deepEqual(remove(list, "1"), [p("2", "A")]);
});

test("toggle_favorite", () => {
  const list = [p("1", "A"), p("2", "B")];
  const on = toggleFavorite(list, "2");
  assert.deepEqual(on.map((x) => x.favorite), [false, true]);
  assert.deepEqual(toggleFavorite(on, "2").map((x) => x.favorite), [false, false]);
});

test("visible_orders_favorites_first", () => {
  const list = [p("1", "beta"), p("2", "Alpha"), p("3", "gamma", "t", true)];
  assert.deepEqual(visible(list, "").map((x) => x.name), ["gamma", "Alpha", "beta"]);
});

test("visible_filters_name_and_text", () => {
  const list = [p("1", "Code review"), p("2", "Other", "please review this"), p("3", "Tests")];
  assert.deepEqual(visible(list, "REVIEW").map((x) => x.id).sort(), ["1", "2"]);
  assert.deepEqual(visible(list, "zzz"), []);
  assert.equal(visible(list, "").length, 3);
});

test("preview_first_line", () => {
  assert.equal(preview("\n  first  \nsecond"), "first");
  assert.equal(preview(""), "");
});

test("new_id_unique", () => {
  assert.notEqual(newId(), newId());
});

console.log(`${passed} passed`);
