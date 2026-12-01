// Tests the Mercurial backend against real throwaway repositories: what the
// panel reads, what every button runs, the history and the diffs, and which
// backend a folder gets. Nothing here needs Herdr. Run: node tests/hg.test.mjs
import { hgBackend, detect } from "../mods/git-changes/vcs.js";
import { gitBackend } from "../mods/git-changes/vcs.js";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, appendFileSync, existsSync, rmSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

// An isolated hg: no user config, a fixed user, plain output.
const empty = join(mkdtempSync(join(tmpdir(), "hgrc-")), "hgrc");
writeFileSync(empty, "");
const env = { ...process.env, HGRCPATH: empty, HGUSER: "T <t@t>", HGPLAIN: "1", HGENCODING: "utf-8",
  GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_NOSYSTEM: "1" };
const base = realpathSync(mkdtempSync(join(tmpdir(), "herdr-hg-"))).split("\\").join("/");
const exec = async (cmd, args, { cwd }) => { const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 20000 }); return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" }; };
const sh = (cwd, cmd, args) => { const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", timeout: 20000 }); if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} [${r.status} ${r.signal ?? ""} ${r.error?.code ?? ""}]: ${r.stderr}${r.stdout}`); return r.stdout; };
const hg = (cwd, ...args) => sh(cwd, "hg", args);
const write = (cwd, file, text) => writeFileSync(join(cwd, file), text);
let n = 0;
const repo = () => { const dir = `${base}/r${n++}`; mkdirSync(dir); hg(dir, "init"); write(dir, "a.txt", "one\n"); hg(dir, "add", "-q", "a.txt"); hg(dir, "commit", "-q", "-m", "init"); return dir; };
const entry = (state, path) => state.status.entries.find((e) => e.path === path);
const log1 = (dir) => hg(dir, "log", "-l", "1", "-T", "{desc}");

let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log(`ok   ${name}`); }
  catch (e) { console.log(`FAIL ${name}\n     ${String(e.stack ?? e).split("\n").slice(0, 4).join("\n     ")}`); process.exitCode = 1; }
};

await test("root: the repository's top folder with forward slashes, or null outside one", async () => {
  const dir = repo(); mkdirSync(`${dir}/sub`);
  assert.equal(await hgBackend(exec).root(`${dir}/sub`, null), dir);
  mkdirSync(`${base}/plain`);
  assert.equal(await hgBackend(exec).root(`${base}/plain`, null), null);
});

await test("read: modified, added, removed, missing and untracked files, the branch and the last commit", async () => {
  const dir = repo();
  write(dir, "b.txt", "b\n"); write(dir, "c.txt", "c\n"); write(dir, "d.txt", "d\n");
  hg(dir, "add", "-q", "b.txt", "c.txt", "d.txt"); hg(dir, "commit", "-q", "-m", "more");
  appendFileSync(`${dir}/a.txt`, "two\n");          // M
  write(dir, "new.txt", "n\n"); hg(dir, "add", "-q", "new.txt"); // A
  hg(dir, "remove", "-q", "b.txt");                  // R
  rmSync(`${dir}/c.txt`);                            // !
  write(dir, "u.txt", "u\n");                        // ?
  const s = await hgBackend(exec).read(dir, null);
  assert.equal(s.hasHead, true);
  assert.equal(s.status.branch.head, "default");
  assert.deepEqual(["a.txt", "new.txt", "b.txt", "c.txt", "u.txt"].map((p) => entry(s, p)?.status), ["M", "A", "D", "D", "A"]);
  assert.equal(entry(s, "u.txt").untracked, true);
  assert.ok(s.status.entries.every((e) => e.staged === "none"), "nothing is selected yet");
  assert.equal(entry(s, "a.txt").add, undefined, "line counts come in numstat");
  assert.deepEqual(s.numstat["a.txt"], { add: 1, del: 0, binary: false });
  assert.equal(s.last.subject, "more");
  assert.equal(s.last.parents.length, 1);
});

await test("read: an empty repository has no head", async () => {
  const dir = `${base}/empty`; mkdirSync(dir); hg(dir, "init");
  write(dir, "x.txt", "x\n");
  const s = await hgBackend(exec).read(dir, null);
  assert.equal(s.hasHead, false);
  assert.equal(s.last, null);
  assert.equal(entry(s, "x.txt").untracked, true);
});

await test("the checkbox selects files for the next commit, and only those are committed", async () => {
  const dir = repo(), b = hgBackend(exec);
  write(dir, "b.txt", "b\n"); hg(dir, "add", "-q", "b.txt"); hg(dir, "commit", "-q", "-m", "b");
  appendFileSync(`${dir}/a.txt`, "two\n"); appendFileSync(`${dir}/b.txt`, "bb\n"); write(dir, "u.txt", "u\n");
  let s = await b.read(dir, null);
  await b.run(dir, null, b.ops.toggle(entry(s, "a.txt"), true));
  await b.run(dir, null, b.ops.toggle(entry(s, "u.txt"), true));
  s = await b.read(dir, null);
  assert.deepEqual(["a.txt", "b.txt", "u.txt"].map((p) => entry(s, p).staged), ["all", "none", "all"]);
  const c = b.ops.commit({ message: "pick", amend: false, mode: "staged" });
  await b.run(dir, null, c.cmds);
  assert.equal(log1(dir), "pick");
  assert.equal(hg(dir, "status", "-c", "a.txt", "u.txt").trim().split("\n").length, 2, "a.txt and u.txt are committed");
  s = await b.read(dir, null);
  assert.deepEqual(s.status.entries.map((e) => [e.path, e.staged]), [["b.txt", "none"]], "b.txt stays modified and the selection is cleared");
});

await test("select all / unselect all, and a selection only lasts while the file has changes", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "two\n"); write(dir, "u.txt", "u\n");
  await b.run(dir, null, b.ops.stageAll());
  let s = await b.read(dir, null);
  assert.ok(s.status.entries.every((e) => e.staged === "all"));
  await b.run(dir, null, b.ops.unstageAll(true));
  s = await b.read(dir, null);
  assert.ok(s.status.entries.every((e) => e.staged === "none"));
  await b.run(dir, null, b.ops.toggle(entry(s, "a.txt"), true));
  hg(dir, "revert", "--no-backup", "a.txt");
  await b.read(dir, null);
  appendFileSync(`${dir}/a.txt`, "again\n");
  s = await b.read(dir, null);
  assert.equal(entry(s, "a.txt").staged, "none", "a file that went clean loses its selection");
});

await test("commit with nothing selected commits every tracked change, missing files too, but no untracked file", async () => {
  const dir = repo(), b = hgBackend(exec);
  write(dir, "c.txt", "c\n"); hg(dir, "add", "-q", "c.txt"); hg(dir, "commit", "-q", "-m", "c");
  appendFileSync(`${dir}/a.txt`, "two\n"); rmSync(`${dir}/c.txt`); write(dir, "u.txt", "u\n");
  const s = await b.read(dir, null);
  assert.equal(b.ops.commit({ message: "x", mode: "none" }).error !== undefined, true, "nothing tracked: an error, as in git");
  await b.run(dir, null, b.ops.commit({ message: "tracked", amend: false, mode: "tracked" }).cmds);
  assert.equal(log1(dir), "tracked");
  assert.deepEqual((await b.read(dir, null)).status.entries.map((e) => e.path), ["u.txt"]);
  assert.equal(s.status.entries.length, 3);
});

await test("amend replaces the last commit, and lastMessage reads its whole message", async () => {
  const dir = repo(), b = hgBackend(exec);
  hg(dir, "commit", "-q", "--amend", "-m", "title\n\nbody line");
  assert.equal(await b.lastMessage(dir, null), "title\n\nbody line");
  appendFileSync(`${dir}/a.txt`, "two\n");
  await b.run(dir, null, b.ops.commit({ message: "better", amend: true, mode: "tracked" }).cmds);
  assert.equal(hg(dir, "log", "-T", "x").length, 1, "still one commit");
  assert.equal(log1(dir), "better");
});

await test("uncommit undoes the last commit and keeps its changes", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "two\n"); hg(dir, "commit", "-q", "-m", "second");
  await b.run(dir, null, b.ops.uncommit(true));
  assert.equal(log1(dir), "init");
  assert.equal(hg(dir, "status").trim(), "M a.txt");
});

await test("shelve stands in for stash: push, list, apply keeps it, pop and drop remove it", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "two\n"); write(dir, "u.txt", "u\n");
  await b.run(dir, null, b.ops.stashPush("wip", {}));
  assert.equal(hg(dir, "status").trim(), "", "untracked files are shelved too");
  let s = await b.read(dir, null);
  assert.equal(s.stashes.length, 1);
  assert.equal(s.stashes[0].subject, "wip");
  const ref = s.stashes[0].ref;
  await b.run(dir, null, b.ops.stash("apply", ref));
  assert.equal((await b.read(dir, null)).stashes.length, 1, "apply keeps it");
  hg(dir, "revert", "-q", "--all", "--no-backup"); hg(dir, "purge", "-q", "--no-confirm");
  await b.run(dir, null, b.ops.stash("pop", "stash@{0}"));
  assert.equal((await b.read(dir, null)).stashes.length, 0, "pop of the latest removes it");
  assert.match(hg(dir, "status"), /M a\.txt/);
  await b.run(dir, null, b.ops.stashPush("", {}));
  s = await b.read(dir, null);
  await b.run(dir, null, b.ops.stash("drop", s.stashes[0].ref));
  assert.equal((await b.read(dir, null)).stashes.length, 0);
});

await test("discard: a change goes back, an added file and an untracked file are removed", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "two\n"); write(dir, "n.txt", "n\n"); hg(dir, "add", "-q", "n.txt"); write(dir, "u.txt", "u\n");
  const s = await b.read(dir, null);
  for (const p of ["a.txt", "n.txt", "u.txt"]) await b.run(dir, null, b.ops.discard(entry(s, p), true));
  assert.equal(hg(dir, "status").trim(), "");
  assert.equal(existsSync(`${dir}/n.txt`), false);
  assert.equal(existsSync(`${dir}/u.txt`), false);
  assert.equal(existsSync(`${dir}/a.txt.orig`), false, "no backup files left behind");
});

await test("discard tracked keeps untracked files; trash untracked removes only those", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "two\n"); write(dir, "u.txt", "u\n");
  await b.run(dir, null, b.ops.discardTracked(true));
  assert.equal(hg(dir, "status").trim(), "? u.txt");
  await b.run(dir, null, b.ops.trashUntracked());
  assert.equal(hg(dir, "status").trim(), "");
});

await test("branches lists named branches and bookmarks; checkout updates to one", async () => {
  const dir = repo(), b = hgBackend(exec);
  hg(dir, "branch", "-q", "feature"); appendFileSync(`${dir}/a.txt`, "f\n"); hg(dir, "commit", "-q", "-m", "on feature");
  hg(dir, "bookmark", "mark");
  const names = await b.branches(dir, null);
  assert.ok(names.includes("default") && names.includes("feature") && names.includes("mark"), names.join(","));
  await b.run(dir, null, b.ops.checkout("default"));
  assert.equal((await b.read(dir, null)).status.branch.head, "default");
  await b.run(dir, null, b.ops.checkout("mark"));
  assert.equal((await b.read(dir, null)).status.branch.head, "mark", "an active bookmark names the head");
});

await test("log: commits newest first with parents, labels and the checked-out one", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "2\n"); hg(dir, "commit", "-q", "-m", "second"); hg(dir, "tag", "-q", "v1");
  hg(dir, "update", "-q", "0"); hg(dir, "branch", "-q", "side"); write(dir, "s.txt", "s\n"); hg(dir, "add", "-q", "s.txt"); hg(dir, "commit", "-q", "-m", "side work");
  const all = await b.log(dir, null, { all: true, limit: 10 });
  assert.equal(all.ok, true);
  assert.deepEqual(all.commits.map((c) => c.subject), ["side work", "Added tag v1 for changeset " + all.commits[2].short, "second", "init"]);
  const root = all.commits.at(-1);
  assert.deepEqual(root.parents, [], "the null parent is dropped");
  assert.equal(all.commits[0].head, true);
  assert.ok(all.commits[0].refs.some((r) => r.kind === "branch" && r.name === "side" && r.head));
  assert.ok(all.commits[2].refs.some((r) => r.kind === "tag" && r.name === "v1"));
  const mine = await b.log(dir, null, { all: false, limit: 10 });
  assert.deepEqual(mine.commits.map((c) => c.subject), ["side work", "init"], "without all: only what leads to the checkout");
});

await test("diffs come in git's format: a file, everything, a commit and a shelf", async () => {
  const dir = repo(), b = hgBackend(exec);
  appendFileSync(`${dir}/a.txt`, "two\n");
  const ctx = await b.diffContext({ area: "all" }, dir, null);
  assert.equal(ctx.hasHead, true);
  const file = await b.diffLines({ area: "file", path: "a.txt" }, dir, null, true);
  assert.equal(file[0], "diff --git a/a.txt b/a.txt");
  assert.ok(file.includes("+two"));
  assert.ok((await b.diffLines({ area: "all" }, dir, null, true)).includes("+two"));
  hg(dir, "commit", "-q", "-m", "second");
  const head = (await b.log(dir, null, { all: true, limit: 1 })).commits[0];
  assert.ok((await b.diffLines({ area: "commit", hash: head.hash }, dir, null, true)).includes("+two"));
  appendFileSync(`${dir}/a.txt`, "three\n");
  await b.run(dir, null, b.ops.stashPush("s", {}));
  const shelf = (await b.read(dir, null)).stashes[0];
  const lines = await b.diffLines({ area: "stash", ref: shelf.ref }, dir, null, true);
  assert.ok(lines.includes("+three"), lines.join("\n"));
  write(dir, "u.txt", "u\n");
  assert.deepEqual((await b.diffContext({ area: "all" }, dir, null)).untracked, ["u.txt"]);
});

await test("a merge conflict shows as conflict, and the checkbox marks it resolved", async () => {
  const dir = repo(), b = hgBackend(exec);
  write(dir, "a.txt", "mine\n"); hg(dir, "commit", "-q", "-m", "mine");
  hg(dir, "update", "-q", "0"); write(dir, "a.txt", "theirs\n"); hg(dir, "commit", "-q", "-m", "theirs");
  spawnSync("hg", ["merge", "--noninteractive", "--tool", "internal:fail"], { cwd: dir, env, timeout: 20000 });
  let s = await b.read(dir, null);
  assert.equal(entry(s, "a.txt").conflict, true);
  assert.equal(entry(s, "a.txt").status, "U");
  write(dir, "a.txt", "both\n");
  await b.run(dir, null, b.ops.toggle(entry(s, "a.txt"), true));
  s = await b.read(dir, null);
  assert.ok(!entry(s, "a.txt").conflict, "resolved");
});

await test("a failing command throws hg's own message", async () => {
  const dir = repo(), b = hgBackend(exec);
  await assert.rejects(b.run(dir, null, b.ops.checkout("nope")), /unknown revision|abort/);
});

await test("detect: each folder gets the backend of its nearest repository", async () => {
  const h = repo(), g = `${base}/g`; mkdirSync(g); sh(g, "git", ["init", "-q"]);
  const inner = `${h}/inner`; mkdirSync(inner); sh(inner, "git", ["init", "-q"]);
  assert.deepEqual(await detect(exec, h, null).then((d) => [d.vcs.name, d.root]), ["hg", h]);
  assert.deepEqual(await detect(exec, g, null).then((d) => [d.vcs.name, d.root]), ["git", g]);
  assert.deepEqual(await detect(exec, inner, null).then((d) => [d.vcs.name, d.root]), ["git", inner]);
  mkdirSync(`${base}/none`);
  assert.equal(await detect(exec, `${base}/none`, null), null);
  assert.equal(gitBackend(exec).name, "git");
});

rmSync(base, { recursive: true, force: true });
console.log(`\n${passed} passed`);
