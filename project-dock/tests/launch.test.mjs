// node tests/launch.test.mjs: which agent a project's + starts, and where.
import { addProject, projectList, setProjectAgent, agentFor, liveSpace, launchPlan, TERMINAL, FALLBACK_AGENT, knownFor, rememberKnown, plainTerminals, closeCommand, tabEntries, moveTarget, groupPrograms, closeTabCommand } from "../mod/projects.js";

let bad = 0, count = 0;
const check = (what, got, want) => {
  count++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { bad++; console.log(`FAIL ${what}:\n  got  ${g}\n  want ${w}`); }
};

// The agent a project starts: its own, else the global default, else claude.
let s = addProject({}, null, "/w/app", { name: "app" });
const app = () => projectList(s, null)[0];
check("fallback is claude", FALLBACK_AGENT, "claude");
check("no defaults: claude", agentFor(app(), null), "claude");
check("global default", agentFor(app(), "codex"), "codex");
s = setProjectAgent(s, null, app().id, "pi");
check("project's own wins", agentFor(app(), "codex"), "pi");
check("other fields kept", [app().root, app().name], ["/w/app", "app"]);
s = setProjectAgent(s, null, app().id, null);
check("cleared: back to global", agentFor(app(), "codex"), "codex");
check("cleared: no field left", "agent" in app(), false);
check("unknown project: no change", setProjectAgent(s, null, "nope", "pi"), s);
check("other machine untouched", setProjectAgent(s, "vps", app().id, "pi"), s);

// The space a project's + adds a tab to: the shown one, else its first main checkout.
const row = (id, { active = false, linked = false } = {}) => ({ w: { id, active }, g: linked ? { linked: true } : null });
check("no spaces", liveSpace([]), null);
check("first main", liveSpace([row("a"), row("b")]), "a");
check("the shown one", liveSpace([row("a"), row("b", { active: true })]), "b");
check("main before worktree", liveSpace([row("wt", { linked: true }), row("m")]), "m");
check("only a worktree", liveSpace([row("wt", { linked: true })]), "wt");

// What runs.
const known = [{ key: "claude", run: ["claude"] }, { key: "codex", run: ["npx", "codex"] }];
const p = { root: "/w/app", name: "app" };
check("open space: a tab there", launchPlan(p, "vps", [row("a")], known, "codex"),
  ["tab.new", { space: "a", folder: "/w/app", argv: ["npx", "codex"] }]);
check("no space: a new one named after the project", launchPlan(p, null, [], known, "claude"),
  ["space.new", { name: "app", folder: "/w/app", machine: "", argv: ["claude"] }]);
check("no space, remote machine", launchPlan(p, "vps", [], known, "claude")[1].machine, "vps");
check("terminal: no argv", launchPlan(p, null, [row("a")], known, TERMINAL), ["tab.new", { space: "a", folder: "/w/app" }]);
check("agent not detected: its key as the program", launchPlan(p, null, [row("a")], [], "claude")[1].argv, ["claude"]);

// The agents found on each machine, kept so a + starts at once.
const found = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true, icon: "x" }, { key: "aider", name: "Aider", run: ["aider"], installed: false }];
let cache = rememberKnown({}, null, found);
check("kept: installed only, key name run icon", knownFor(cache, null), [{ key: "claude", name: "Claude Code", run: ["claude"], icon: "x" }]);
check("kept: tint when set", knownFor(rememberKnown({}, null, [{ ...found[0], tint: true }]), null)[0].tint, true);
check("no icon: none kept", knownFor(rememberKnown({}, null, [{ key: "pi", name: "Pi", run: ["pi"], installed: true }]), null), [{ key: "pi", name: "Pi", run: ["pi"] }]);
check("other machine: nothing yet", knownFor(cache, "vps"), []);
check("same again: same cache", rememberKnown(cache, null, found), cache);
cache = rememberKnown(cache, "vps", found.slice(1));
check("machines apart", [knownFor(cache, null).length, knownFor(cache, "vps").length], [1, 0]);
check("no cache", knownFor(undefined, null), []);

// The plain terminals of a space (no agent in them), in pane order.
const pane = (pane, tab, { terminal = "t" + pane, agent = false, status = null } = {}) =>
  ({ pane, tab, terminal, status, program: { agent, shell: !agent, name: "pwsh" }, title: "x", name: null, focused: false });
const ps = [pane("1", "A"), pane("2", "A", { agent: true, status: "idle" }), pane("3", "B"), pane("4", "Z"), pane("5", "A", { terminal: null })];
check("shells of the space's tabs", plainTerminals(ps, ["A", "B"]).map((p) => p.pane), ["1", "3"]);
check("no tabs", plainTerminals(ps, []), []);

// Closing a pane: the last one of its space closes the space, asked no more (the
// project stays in the list, so nothing is lost); any other closes only the pane.
const sp = [{ id: "S1", tabs: [{ id: "A" }, { id: "B" }] }, { id: "S2", tabs: [{ id: "C" }] }];
const pp = [{ pane: "1", tab: "A" }, { pane: "2", tab: "B" }, { pane: "3", tab: "C" }];
check("one of several", closeCommand("1", pp, sp), ["pane.close", { pane: "1" }]);
check("last of its space", closeCommand("3", pp, sp), ["space.close", { id: "S2", confirmed: true }]);
check("a mod pane keeps it open", closeCommand("3", [...pp, { pane: "4", tab: "C" }], sp), ["pane.close", { pane: "3" }]);
check("unknown pane", closeCommand("9", pp, sp), ["pane.close", { pane: "9" }]);

// A space's list goes by tab, in the space's order: each tab's terminal panes
// (agents and shells alike) in pane order; mod panes and empty tabs left out.
const space = { tabs: [{ id: "T2", index: 1 }, { id: "T1", index: 2 }, { id: "T3", index: 3 }] };
const tp = [
  { pane: "a", tab: "T1", terminal: "t1" }, { pane: "b", tab: "T2", terminal: "t2" },
  { pane: "c", tab: "T1", terminal: "t3" }, { pane: "m", tab: "T3", terminal: null }, { pane: "z", tab: "X", terminal: "t9" },
];
check("by tab, in tab order", tabEntries(space, tp).map((e) => [e.tab.id, e.panes.map((p) => p.pane)]), [["T2", ["b"]], ["T1", ["a", "c"]]]);
check("no tabs", tabEntries({ tabs: [] }, tp), []);

// Where a dragged tab goes when dropped on another (tab.move's index, from 1).
check("down onto the last", moveTarget(space, "T2", "T3"), { id: "T2", index: 3 });
check("up onto the first", moveTarget(space, "T3", "T2"), { id: "T3", index: 1 });
check("onto itself: nothing", moveTarget(space, "T1", "T1"), null);
check("unknown tab: nothing", moveTarget(space, "T1", "Q"), null);

// A group's icons: one per program in it, in pane order, none twice.
const prog = (key) => ({ program: { key, name: key, icon: `icons/${key}.svg` } });
check("two claudes and a codex", groupPrograms([prog("claude"), prog("claude"), prog("codex")]).map((p) => p.key), ["claude", "codex"]);
check("a terminal and codex", groupPrograms([prog("pwsh"), prog("codex")]).map((p) => p.key), ["pwsh", "codex"]);
check("no program: left out", groupPrograms([{ program: null }, prog("codex")]).map((p) => p.key), ["codex"]);

// Closing a group closes its tab; the last tab of its space closes the space, unasked.
const two = [{ id: "S1", tabs: [{ id: "A" }, { id: "B" }] }, { id: "S2", tabs: [{ id: "C" }] }];
check("one of several tabs", closeTabCommand("A", two), ["tab.close", { id: "A", confirmed: true }]);
check("last tab of its space", closeTabCommand("C", two), ["space.close", { id: "S2", confirmed: true }]);
check("unknown tab", closeTabCommand("Q", two), ["tab.close", { id: "Q", confirmed: true }]);

console.log(bad ? `${bad} of ${count} failed` : `all ${count} passed`);
process.exit(bad ? 1 : 0);
