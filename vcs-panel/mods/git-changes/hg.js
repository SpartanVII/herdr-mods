// Mercurial's side of the panel: the arguments hg runs with and how its output
// becomes the shapes git.js gives the panel (status entries, branch, log
// commits, stashes). No Herdr imports, so node can test it.
// Mercurial has no staging area: what the checkbox picks is kept by the
// backend (vcs.js) and handed to `hg commit` as files.
import { ago } from "./git.js";

// Before every command: forward slashes in paths, no prompts, no pager or color.
export const FLAGS = ["--config", "ui.slash=true", "--noninteractive", "--pager", "never", "--color", "never"];
// The fields of one commit, unit-separated, one record per commit.
const FIELDS = ["{node}", "{short(node)}", "{p1.node} {p2.node}", "{desc|firstline}", "{author|person}", "{date|hgdate}", "{branch}", "{bookmarks}", "{tags}", "{activebookmark}"];
export const LOG_TEMPLATE = `${FIELDS.join("\x1f")}\x1e`;
const NULL = /^0+$/;

// A file argument hg takes literally, from the repository root.
export const file = (path) => `path:${path}`;

// `hg status -Tjson` and `hg resolve -l -Tjson`: one entry per path, as parseStatus returns them.
// R (removed) and ! (missing) are both deletions; ? is untracked.
export function parseStatus(statusJson, resolveJson, selected = new Set()) {
  const entries = [], byPath = new Map();
  for (const s of JSON.parse(statusJson || "[]")) {
    const e = s.status === "?" ? { path: s.path, status: "A", untracked: true }
      : { path: s.path, status: s.status === "R" || s.status === "!" ? "D" : s.status, ...(s.status === "!" ? { missing: true } : {}) };
    entries.push(e); byPath.set(s.path, e);
  }
  for (const r of JSON.parse(resolveJson || "[]")) {
    if (String(r.mergestatus).toUpperCase() !== "U") continue;
    const e = byPath.get(r.path) ?? (entries.push({ path: r.path }), entries.at(-1));
    e.status = "U"; e.conflict = true;
  }
  for (const e of entries) e.staged = !e.conflict && selected.has(e.path) ? "all" : "none";
  return entries;
}

// Added and removed lines per file, counted from `hg diff --git`, as git's --numstat gives them.
export function parseNumstat(diff) {
  const stats = {};
  let cur = null;
  for (const line of diff.split("\n")) {
    const m = /^diff --git a\/(.*) b\/(.*)$/.exec(line);
    if (m) { cur = stats[m[2]] = { add: 0, del: 0, binary: false }; continue; }
    if (!cur) continue;
    if (line.startsWith("GIT binary patch") || line.startsWith("Binary file")) cur.binary = true;
    else if (line.startsWith("+") && !line.startsWith("+++")) cur.add++;
    else if (line.startsWith("-") && !line.startsWith("---")) cur.del++;
  }
  return stats;
}

// `hg log -T LOG_TEMPLATE`: commits as git.js's parseLog gives them. A branch label goes
// on the heads of named branches (`heads`), the checked-out commit is `head`.
export function parseLog(text, { heads = new Set(), current = null } = {}) {
  return text.split("\x1e").filter((r) => r.trim()).map((record) => {
    const [hash, short, parents, subject, author, date, branch, bookmarks, tags, active] = record.replace(/^\n/, "").split("\x1f");
    const head = hash === current, refs = [];
    const marks = bookmarks ? bookmarks.split(" ") : [];
    if (heads.has(hash)) refs.push({ kind: "branch", name: branch, head: head && !active });
    for (const b of marks) refs.push({ kind: "branch", name: b, head: head && b === active });
    if (head && !refs.some((r) => r.head)) refs.push({ kind: "detached", name: "HEAD" });
    for (const t of tags ? tags.split(" ") : []) if (t !== "tip") refs.push({ kind: "tag", name: t });
    const time = Number((date ?? "").split(" ")[0]);
    return { hash, short, parents: (parents ?? "").split(" ").filter((p) => p && !NULL.test(p)), subject, author, time, when: ago(time), refs, head, branch, active: active || null };
  });
}

// `hg shelve -l`: "name   (5s ago)    message".
export function parseShelves(text) {
  return text.split("\n").map((l) => /^(\S+)\s+\((.*?)\)\s+(.*)$/.exec(l.trimEnd())).filter(Boolean)
    .map(([, ref, when, subject]) => ({ ref, subject: subject.replace(/^changes to: /, ""), when: when.replace(/ ago$/, "") }));
}

// A diff's lines, without the header `hg shelve -p` puts before it.
export function diffLines(text) {
  const lines = text.replace(/\n$/, "").split("\n").filter((l, i, a) => l || i < a.length - 1);
  const start = lines.findIndex((l) => l.startsWith("diff --git"));
  return start > 0 ? lines.slice(start) : start === 0 || !text.trim() ? lines : [];
}

// hg's own words: the abort and what follows it.
export function hgError(result) {
  const lines = (result.stderr || result.stdout || "").split("\n").map((l) => l.trimEnd()).filter(Boolean);
  return lines.slice(-6).join("\n") || `hg exited with ${result.code}`;
}

// hg push/pull/incoming/outgoing exit 1 when there was nothing to move: not a failure.
export const nothingMoved = (r) => r.code === 1 && /no changes found/.test(`${r.stdout}${r.stderr}`);
