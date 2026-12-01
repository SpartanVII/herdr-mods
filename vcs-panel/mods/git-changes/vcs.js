// The version-control backend: the only place that runs a VCS program. The
// panel, the diff tab and the history ask it for state and hand it the
// commands its `ops` build, so they never know which VCS is underneath.
// Every call gets the repository root (and machine) explicitly; nothing here
// looks at the focused pane, so whoever picks the repository decides it.
// `exec` is Herdr's, passed in so this module stays testable under node.
import * as G from "./git.js";
import * as M from "./hg.js";

// One backend of each kind per exec, so state a backend keeps (hg's selection) survives refreshes.
const made = new WeakMap();
const backends = (exec) => {
  if (!made.has(exec)) made.set(exec, { git: gitBackend(exec), hg: hgBackend(exec) });
  return made.get(exec);
};

// The nearest repository around `cwd`, git or hg, with its backend: { vcs, root }, or null.
// A git repository inside an hg one (or the other way round) wins, being nearer.
export async function detect(exec, cwd, on) {
  const { git, hg } = backends(exec);
  const [g, h] = await Promise.all([git.root(cwd, on), hg.root(cwd, on)]);
  if (g === null && h === null) return null;
  if (h === null || (g !== null && g.length >= h.length)) return { vcs: git, root: g };
  return { vcs: hg, root: h };
}

export function gitBackend(exec) {
  // Reads never write under .git (see G.READ); writes run as given.
  const read = (root, on, args) => exec("git", [...G.READ, ...args], { cwd: root, on });

  return {
    name: "git",

    // The repository's top folder for `cwd`, or null when it isn't in one.
    async root(cwd, on) {
      const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
      return r.code === 0 ? r.stdout.trim() : null;
    },

    // Everything the Changes tab shows: status, line counts, stashes, remotes and the last commit.
    async read(root, on) {
      const status = await read(root, on, G.STATUS);
      if (status.code !== 0) throw new Error(G.gitError(status));
      const s = G.parseStatus(status.stdout), hasHead = Boolean(s.branch.oid);
      const [stats, stash, remote, last] = await Promise.all([
        hasHead ? read(root, on, ["diff", "HEAD", ...G.NUMSTAT]).then((r) => [r]) : Promise.all([read(root, on, ["diff", "--cached", ...G.NUMSTAT]), read(root, on, ["diff", ...G.NUMSTAT])]),
        read(root, on, G.STASHES), read(root, on, ["remote"]),
        hasHead ? read(root, on, G.historyArgs({ all: false, limit: 1 })) : null]);
      return {
        status: s, hasHead,
        numstat: G.parseNumstat(...stats.filter((r) => r.code === 0).map((r) => r.stdout)),
        stashes: stash.code === 0 ? G.parseStashes(stash.stdout) : [],
        remotes: remote.code === 0 ? remote.stdout.split("\n").filter(Boolean) : [],
        last: last?.code === 0 ? G.parseLog(last.stdout)[0] ?? null : null,
      };
    },

    // The commit graph's log. `text` is the raw output, so a caller can tell when nothing moved.
    async log(root, on, opts) {
      const r = await read(root, on, G.historyArgs(opts));
      return r.code === 0 ? { ok: true, text: r.stdout, commits: G.parseLog(r.stdout) } : { ok: false, error: G.gitError(r) };
    },

    // The last commit's whole message, body too, or null.
    async lastMessage(root, on) {
      const r = await read(root, on, ["log", "-1", "--format=%B"]);
      return r.code === 0 ? r.stdout.trim() : null;
    },

    // Local branch names, most recently committed first.
    async branches(root, on) {
      const r = await read(root, on, G.BRANCHES);
      return r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
    },

    // What a diff needs to know first: whether there is a commit, and (for "all") the untracked files.
    async diffContext(item, root, on) {
      const head = await read(root, on, ["rev-parse", "--verify", "-q", "HEAD"]);
      let untracked = [];
      if (item.area === "all") {
        const r = await read(root, on, ["ls-files", "--others", "--exclude-standard", "-z"]);
        untracked = r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
      }
      return { hasHead: head.code === 0, untracked };
    },

    // The VCS's own diff lines for an item (untracked files are read by the caller).
    async diffLines(item, root, on, hasHead) {
      const lines = [];
      for (const args of G.diffArgs(item, hasHead)) {
        const r = await read(root, on, args);
        if (r.code !== 0) throw new Error(G.gitError(r));
        lines.push(...r.stdout.replace(/\n$/, "").split("\n").filter((l, i, a) => l || i < a.length - 1));
      }
      return lines;
    },

    // Runs commands built by `ops` in order, stopping at the first failure.
    async run(root, on, cmds) {
      for (const args of cmds) {
        const r = await exec("git", args, { cwd: root, on });
        if (r.code !== 0) throw new Error(G.gitError(r));
      }
    },

    // The commands behind the panel's actions, for `run`.
    ops: {
      toggle: G.toggleArgs, stageAll: G.stageAllArgs, unstageAll: G.unstageAllArgs,
      discard: G.discardArgs, discardTracked: G.discardTrackedArgs, trashUntracked: G.trashUntrackedArgs,
      commit: G.commitArgs, push: G.pushArgs, pull: G.pullArgs, fetch: G.fetchArgs,
      stashPush: G.stashPushArgs, stash: G.stashArgs, uncommit: G.uncommitArgs,
      checkout: G.checkoutArgs, checkoutRemote: G.checkoutRemoteArgs, detach: G.detachArgs, revert: G.revertArgs,
    },
  };
}

export function hgBackend(exec) {
  const hg = (root, on, args) => exec("hg", [...M.FLAGS, ...args], { cwd: root, on });
  const must = async (root, on, args) => {
    const r = await hg(root, on, args);
    if (r.code !== 0 && !M.nothingMoved(r)) throw new Error(M.hgError(r));
    return r;
  };
  // What the checkbox picked, per repository: hg commits these files.
  const picks = new Map();
  const picked = (root, on) => {
    const k = JSON.stringify([on ?? null, root]);
    if (!picks.has(k)) picks.set(k, new Set());
    return picks.get(k);
  };
  const changed = async (root, on) => M.parseStatus((await must(root, on, ["status", "-Tjson"])).stdout, "[]");
  const current = async (root, on) => {
    const r = await hg(root, on, ["log", "-r", ".", "-T", "{node}"]);
    return r.code === 0 && !/^0+$/.test(r.stdout.trim()) ? r.stdout.trim() : null;
  };

  // Pseudo-commands the panel's actions build where hg has no command of its own.
  const special = {
    async select(root, on, { paths, on: add }) { const s = picked(root, on); for (const p of paths) add ? s.add(p) : s.delete(p); },
    async selectAll(root, on, add) {
      const s = picked(root, on);
      if (!add) return s.clear();
      for (const e of await changed(root, on)) s.add(e.path);
    },
    // Commits the picked files, or every tracked change when none is picked.
    async commit(root, on, { message, amend, mode }) {
      const text = message.trim() || (amend ? (await must(root, on, ["log", "-r", ".", "-T", "{desc}"])).stdout : "");
      const entries = await changed(root, on), s = picked(root, on);
      const files = mode === "staged" ? entries.filter((e) => s.has(e.path)) : entries.filter((e) => !e.untracked);
      // New and missing files only go in once hg adds or removes them.
      const moved = mode === "staged" ? files.filter((e) => e.untracked || e.missing) : files.filter((e) => e.missing);
      if (moved.length) await must(root, on, ["addremove", "--", ...moved.map((e) => M.file(e.path))]);
      await must(root, on, ["commit", ...(amend ? ["--amend"] : []), "-m", text, ...(mode === "staged" ? ["--", ...files.map((e) => M.file(e.path))] : [])]);
      s.clear();
    },
    async shelveSelected(root, on, { message }) {
      const paths = [...picked(root, on)].map(M.file);
      await must(root, on, ["shelve", "-u", ...(message ? ["-m", message] : []), "--", ...paths]);
      picked(root, on).clear();
    },
  };

  return {
    name: "hg",

    async root(cwd, on) {
      const r = await exec("hg", ["root"], { cwd, on });
      return r.code === 0 ? r.stdout.trim().split("\\").join("/") : null;
    },

    async read(root, on) {
      const s = picked(root, on);
      const [status, resolve, here, diff, shelves, paths, draft] = await Promise.all([
        must(root, on, ["status", "-Tjson"]), hg(root, on, ["resolve", "-l", "-Tjson"]),
        hg(root, on, ["log", "-r", ".", "-T", M.LOG_TEMPLATE]), hg(root, on, ["diff", "--git"]),
        hg(root, on, ["shelve", "-l"]), hg(root, on, ["paths", "-q"]),
        hg(root, on, ["log", "-r", "draft() and ::.", "-T", "x"])]);
      const entries = M.parseStatus(status.stdout, resolve.code === 0 ? resolve.stdout : "[]", s);
      // A pick lasts while its file has changes.
      const now = new Set(entries.map((e) => e.path));
      for (const p of s) if (!now.has(p)) s.delete(p);
      const last = here.code === 0 ? M.parseLog(here.stdout)[0] ?? null : null;
      const hasHead = Boolean(last && !/^0+$/.test(last.hash));
      const remotes = paths.code === 0 ? paths.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
      return {
        status: {
          entries,
          branch: { head: last?.active || last?.branch || "default", oid: hasHead ? last.hash : null,
            upstream: remotes.includes("default") ? "default" : remotes[0] ?? null,
            ahead: draft.code === 0 ? draft.stdout.length : 0, behind: 0, detached: false },
        },
        hasHead,
        numstat: diff.code === 0 ? M.parseNumstat(diff.stdout) : {},
        stashes: shelves.code === 0 ? M.parseShelves(shelves.stdout) : [],
        remotes,
        last: hasHead ? last : null,
      };
    },

    // Newest first: every commit, or only those leading to the checkout.
    async log(root, on, { all, limit }) {
      const [r, heads, at] = await Promise.all([
        hg(root, on, ["log", "-r", all ? "reverse(all())" : "reverse(::.)", "-l", String(limit), "-T", M.LOG_TEMPLATE]),
        hg(root, on, ["heads", "-T", "{node}\n"]), current(root, on)]);
      if (r.code !== 0) return { ok: false, error: M.hgError(r) };
      const commits = M.parseLog(r.stdout, { heads: new Set(heads.stdout.split("\n").filter(Boolean)), current: at });
      return { ok: true, text: `${at}\n${r.stdout}`, commits };
    },

    async lastMessage(root, on) {
      const r = await hg(root, on, ["log", "-r", ".", "-T", "{desc}"]);
      return r.code === 0 ? r.stdout.trim() : null;
    },

    // Named branches (newest first), then bookmarks.
    async branches(root, on) {
      const [b, m] = await Promise.all([hg(root, on, ["branches", "-T", "{branch}\n"]), hg(root, on, ["bookmarks", "-T", "{bookmark}\n"])]);
      return [...new Set([b, m].flatMap((r) => (r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [])))];
    },

    async diffContext(item, root, on) {
      const hasHead = (await current(root, on)) !== null;
      let untracked = [];
      if (item.area === "all") {
        const r = await hg(root, on, ["status", "-u", "-n"]);
        untracked = r.code === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
      }
      return { hasHead, untracked };
    },

    async diffLines(item, root, on) {
      const args = item.area === "stash" ? ["shelve", "-p", item.ref]
        : item.area === "commit" ? ["diff", "--git", "-c", item.hash]
        : ["diff", "--git", ...(item.area === "all" ? [] : ["--", M.file(item.path)])];
      return M.diffLines((await must(root, on, args)).stdout);
    },

    // Runs commands in order, stopping at the first failure: hg arguments, or { kind: args } for `special`.
    async run(root, on, cmds) {
      for (const cmd of cmds) {
        if (Array.isArray(cmd)) await must(root, on, cmd);
        else { const [kind, args] = Object.entries(cmd)[0]; await special[kind](root, on, args); }
      }
    },

    ops: {
      // A conflict is marked resolved; anything else is picked for the next commit, or unpicked.
      toggle: (e) => [e.conflict ? ["resolve", "-m", "--", M.file(e.path)] : { select: { paths: [e.path], on: e.staged !== "all" } }],
      stageAll: () => [{ selectAll: true }],
      unstageAll: () => [{ selectAll: false }],
      // Back to the last commit; an added or untracked file is removed.
      discard: (e) => (e.untracked ? [["purge", "--no-confirm", "--", M.file(e.path)]]
        : e.status === "A" ? [["forget", "--", M.file(e.path)], ["purge", "--no-confirm", "--", M.file(e.path)]]
        : [["revert", "--no-backup", "--", M.file(e.path)]]),
      discardTracked: () => [["revert", "--all", "--no-backup"]],
      trashUntracked: () => [["purge", "--no-confirm"]],
      commit({ message, amend, mode }) {
        if (mode === "conflict") return { error: "Resolve the merge conflicts first (tick each file when it is fixed)" };
        if (!message.trim() && !amend) return { error: "Write a commit message" };
        if (!amend && mode === "none") return { error: "Nothing picked or tracked to commit" };
        return { cmds: [{ commit: { message, amend, mode } }] };
      },
      push: (branch, remotes, { force } = {}) => (remotes.length ? { cmds: [["push", "-r", ".", ...(force ? ["-f"] : [])]] } : { error: "This repository has no remote" }),
      pull: (branch, { rebase } = {}) => (branch.upstream ? { cmds: [rebase ? ["--config", "extensions.rebase=", "pull", "--rebase"] : ["pull", "-u"]] } : { error: "This repository has no remote to pull from" }),
      fetch: () => [["pull"]],
      stashPush: (message, { staged } = {}) => (staged ? [{ shelveSelected: { message: message.trim() } }] : [["shelve", "-u", ...(message.trim() ? ["-m", message.trim()] : [])]]),
      // "stash@{0}" is the panel's name for the latest one.
      stash: (op, ref) => {
        const name = ref.startsWith("stash@") ? [] : [ref];
        return op === "drop" ? [["shelve", "--delete", ...name]] : [["unshelve", ...(op === "apply" ? ["--keep"] : []), ...name]];
      },
      uncommit: () => [["--config", "extensions.uncommit=", "uncommit"]],
      checkout: (name) => [["update", "--", name]],
      checkoutRemote: (name) => [["update", "--", name]],
      detach: (hash) => [["update", "-r", hash]],
      revert: (hash) => [["backout", "--merge", "-r", hash, "-m", `Backed out changeset ${hash.slice(0, 12)}`]],
    },
  };
}
