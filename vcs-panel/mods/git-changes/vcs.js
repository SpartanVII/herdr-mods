// The version-control backend: the only place that runs a VCS program. The
// panel, the diff tab and the history ask it for state and hand it the
// commands its `ops` build, so they never know which VCS is underneath.
// Every call gets the repository root (and machine) explicitly; nothing here
// looks at the focused pane, so whoever picks the repository decides it.
// `exec` is Herdr's, passed in so this module stays testable under node.
import * as G from "./git.js";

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
