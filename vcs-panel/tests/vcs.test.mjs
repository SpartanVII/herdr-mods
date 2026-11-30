// Tests the backend seam: the panel, the diff tab and the history never run a
// VCS program themselves; the backend does, always in the repository root it
// is given. Nothing here needs Herdr. Run: node tests/vcs.test.mjs
import { gitBackend } from "../mods/git-changes/vcs.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const modDir = join(dirname(fileURLToPath(import.meta.url)), "../mods/git-changes");

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${String(e.message).split("\n").join("\n     ")}`); process.exitCode = 1; }
};

// A stand-in for Herdr's exec that records every call and answers from `reply`.
const recorder = (reply = () => ({ code: 0, stdout: "", stderr: "" })) => {
  const calls = [];
  const exec = async (cmd, args, opts) => { calls.push({ cmd, args, ...opts }); return reply(cmd, args, opts); };
  return { calls, exec };
};

await test("only the backend runs a VCS program", () => {
  for (const f of ["panel.js", "diff.js", "history.js"]) {
    const src = readFileSync(join(modDir, f), "utf8");
    assert.ok(!/\bexec\s*\(/.test(src), `${f} calls exec directly`);
  }
});

await test("root: asks in the given folder and returns the top, or null outside a repository", async () => {
  const ok = recorder(() => ({ code: 0, stdout: "C:/repo\n", stderr: "" }));
  assert.equal(await gitBackend(ok.exec).root("C:/repo/src", "m1"), "C:/repo");
  assert.deepEqual([ok.calls[0].cmd, ok.calls[0].cwd, ok.calls[0].on], ["git", "C:/repo/src", "m1"]);
  const no = recorder(() => ({ code: 128, stdout: "", stderr: "fatal: not a git repository" }));
  assert.equal(await gitBackend(no.exec).root("C:/elsewhere", null), null);
});

await test("read: every call runs in the root it is given", async () => {
  const status = "# branch.oid abc\0# branch.head main\0";
  const r = recorder((cmd, args) => ({ code: 0, stdout: args.includes("status") ? status : "", stderr: "" }));
  const state = await gitBackend(r.exec).read("C:/other", "m2");
  assert.equal(state.hasHead, true);
  assert.equal(state.status.branch.head, "main");
  assert.ok(r.calls.length > 1);
  for (const c of r.calls) assert.deepEqual([c.cmd, c.cwd, c.on], ["git", "C:/other", "m2"]);
});

await test("run: runs commands in order in the root and stops at the first failure", async () => {
  const r = recorder((cmd, args) => (args[0] === "commit" ? { code: 1, stdout: "", stderr: "nothing to commit" } : { code: 0, stdout: "", stderr: "" }));
  const b = gitBackend(r.exec);
  await assert.rejects(b.run("C:/r", null, [["add", "-A"], ["commit", "-m", "x"], ["push"]]), /nothing to commit/);
  assert.deepEqual(r.calls.map((c) => [c.args[0], c.cwd]), [["add", "C:/r"], ["commit", "C:/r"]]);
});

await test("writes keep git's own arguments: the panel's actions build the same commands as git.js", async () => {
  const b = gitBackend(recorder().exec);
  const e = { path: "a.txt", staged: "none" };
  assert.deepEqual(b.ops.toggle(e, true), [["add", "-A", "--", "a.txt"]]);
  assert.deepEqual(b.ops.checkout("dev"), [["switch", "dev"]]);
  assert.deepEqual(b.ops.stash("pop", "stash@{0}"), [["stash", "pop", "stash@{0}"]]);
});

console.log(`\n${passed} passed`);
