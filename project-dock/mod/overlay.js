// The sidebar's own popups, opened as overlays of this mod (props.role):
//   "project-menu"  a project's right-click menu: New agent here, Choose agent…,
//                   Edit project…, Remove project
//   "tab-menu"      a group's (a split tab's) right-click menu: Rename…, Close
//   "rename"        an agent's or terminal's name (empty: the conversation's again),
//                   or a group's (props.tab; empty: "Group" again)
//   "agent-menu"    the agents a project can start (its ▾): a click starts one, the
//                   star makes it the project's default
//   "edit"          a project's name and folder
//   "save"          saves the Claude conversation of a pane (props.pane, .terminal)
//                   in its project, says so in a notification and closes itself
//   "saved-menu"    a saved conversation's right-click menu: Rename…, Remove
//                   ("rename" with props.saved renames one)
//   "add"           a new project: its name and folder (Choose… opens the system's
//                   folder picker on this computer; another machine's is typed)
// An agent's or terminal's right-click menu is dock-menu, the same one the terminal
// itself opens (openPaneMenu). Styled like Herdr's menu and prompt.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, openOverlay, run, theme, shared, setShared, exec, home, pickFolder, knownAgents, panes, agents, spaces, terminals, hc, notify, readTextFile } from "herdr";
import { session } from "./session.js";
import { icon } from "./agents.js";
import { projectList, addProject, removeProject, editProject, taken, closeCommand, closeTabCommand, setProjectAgent, agentFor, launchPlan, TERMINAL, FALLBACK_AGENT, knownFor, rememberKnown, projectFor, placedOf, repoRoot } from "./projects.js";
import { parseSession, saveConversation, renameSaved, removeSaved, isClaudeAgent } from "./saved.js";

export const STORE = "project-dock.projects";
// Projects kept by Paddock, read until this mod writes its own list.
const PADDOCK = "paddock.projects";
export const store = () => shared(STORE) ?? shared(PADDOCK) ?? {};
export const project = (machine, id) => projectList(store(), machine).find((p) => p.id === id);

// The agent every project starts unless it has its own (claude when unset).
export const DEFAULT_AGENT = "project-dock.agent";
export const globalAgent = () => shared(DEFAULT_AGENT) ?? FALLBACK_AGENT;
export const setGlobalAgent = (key) => setShared(DEFAULT_AGENT, key);

// The rows launchPlan needs from a space id (a menu only knows the id).
const rowsOf = (space) => (space ? [{ w: { id: space, active: true }, g: null }] : []);

// The agents found on each machine, kept in shared state: knownAgents() asks a shell,
// too slow to wait for on a click, and a menu closes before it would answer.
const KNOWN = "project-dock.known";
export const knownCache = () => shared(KNOWN) ?? {};
export async function refreshKnown(machine) {
  const found = await knownAgents({ on: machine ?? null }).catch(() => null);
  if (!found) return;
  const was = knownCache(), now = rememberKnown(was, machine, found);
  if (now !== was) setShared(KNOWN, now);
}

// Starts `choice` (an agent's key, or TERMINAL) in the project: a tab in its open
// space (`rows`: its spaces' rows, or rowsOf an id), else a new space in its folder.
// At once: an agent not found yet runs as the program named by its key.
export function launch(p, machine, rows, choice = agentFor(p, globalAgent())) {
  const [name, args] = launchPlan(p, machine, rows, knownFor(knownCache(), machine), choice);
  run(name, args);
}

// A folder's real path on its machine, or null when there's none. There, the shell
// expands "~" and resolves the path. Here, a program can't start in a missing folder
// (exec rejects), whatever it would have said, in whatever language.
async function existing(path, machine) {
  if (machine) {
    const script = 'p=$1; case $p in "~"|"~/"*) p=$HOME${p#"~"};; esac; cd -- "$p" 2>/dev/null && pwd -P';
    const r = await exec("sh", ["-c", script, "sh", path], { on: machine }).catch(() => null);
    return r?.code === 0 ? r.stdout.trim() : null;
  }
  const full = path.replace(/^~(?=$|[\\/])/, home());
  const r = await exec("git", ["rev-parse", "--git-dir"], { cwd: full }).catch(() => null);
  return r ? full : null;
}

export class Overlay {
  init(cx) {
    const p = props();
    this.at = 0;
    this.error = null;
    this.handle = cx.focus_handle();
    if (p.role === "project-menu") { this.handle.focus(); return; }
    if (p.role === "agent-menu") { this.handle.focus(); this.loadAgents(cx); return; }
    if (p.role === "tab-menu" || p.role === "saved-menu") { this.handle.focus(); return; }
    if (p.role === "save") { this.save(cx); return; }
    const was = p.role === "edit" ? project(p.machine, p.id) : null;
    const field = (value, placeholder) => {
      const input = InputState.new({ value, placeholder });
      input.on("change", (_e, cx) => { this.error = null; cx.notify(); });
      input.on("submit", (_e, cx) => this.submit(cx));
      input.on("focus", (_e, cx) => { this.focus = input; cx.notify(); });
      return input;
    };
    if (p.role === "rename") {
      const { name, placeholder } = p.saved ? savedNames(p) : p.tab ? tabNames(p.tab) : paneNames(p.pane);
      this.name = field(name, placeholder);
      this.path = null;
    } else {
      this.name = field(was?.name ?? "", "");
      this.path = field(was?.root ?? "", p.machine ? "~/code/app" : "");
    }
    const first = this.name ?? this.path;
    const value = first.value();
    if (value) first.set_selected_range({ start: 0, end: value.length });
    this.focus = first;
    first.focus();
    cx.timer.after(600, () => first.focus());
  }

  // A group's menu: Rename… (the tab's name, shown in the tab bar too) and Close (the
  // whole tab, its panes too).
  tabItems() {
    const { tab } = props();
    return [
      { label: "Rename…", icon: "square-pen", run: () => openRenameTab(tab) },
      { label: "Close", icon: "x", line: true, run: () => closeTab(tab) },
    ];
  }

  // The items of whichever menu this is.
  menuItems() {
    const role = props().role;
    return role === "agent-menu" ? this.agentItems() : role === "tab-menu" ? this.tabItems() : role === "saved-menu" ? this.savedItems() : this.items();
  }

  // A saved conversation's menu: Rename… (empty: its conversation's name again), Remove.
  savedItems() {
    const { machine, project: pid, id } = props();
    return [
      { label: "Rename…", icon: "square-pen", run: () => openRenameSaved(machine, pid, id) },
      { label: "Remove", icon: "x", line: true, run: () => setShared(STORE, removeSaved(store(), machine, pid, id)) },
    ];
  }

  // Saves the pane's conversation, then tells how it went and closes.
  save(cx) {
    const p = props();
    cx.spawn(async () => {
      const body = await saveFromPane(p.pane, p.terminal).catch(() => "Couldn't save this conversation.");
      notify({ title: "Saved conversations", body });
      closeOverlay(p.overlay);
    });
  }

  items() {
    const { machine, id } = props();
    return [
      { label: "New agent here", icon: "plus", run: () => { const p = project(machine, id); if (p) launch(p, machine, rowsOf(props().space)); } },
      { label: "Choose agent…", icon: "terminal", run: () => openAgents(machine, id, props().space) },
      { label: "Edit project…", icon: "square-pen", run: () => openEdit(machine, id) },
      { label: "Remove project", icon: "x", line: true, run: () => setShared(STORE, removeProject(store(), machine, id)) },
    ];
  }

  // Asks for the machine's agents only when none were found yet (the sidebar keeps
  // them up to date); the menu shows the kept ones meanwhile.
  loadAgents(cx) {
    const machine = props().machine ?? null;
    this.looking = !knownFor(knownCache(), machine).length;
    if (!this.looking) return;
    cx.spawn(async (cx) => { await refreshKnown(machine); this.looking = false; cx.notify(); });
  }

  // The installed agents of the project's machine, then a plain terminal.
  get agents() {
    const list = knownFor(knownCache(), props().machine);
    return list.length || !this.looking ? [...list, { key: TERMINAL, name: "Terminal" }] : null;
  }

  agentItems() {
    const { machine, id, space } = props(), p = project(machine, id);
    if (!p || !this.agents) return [];
    const global = globalAgent(), mine = agentFor(p, global);
    const items = this.agents.map((a) => ({
      label: a.name, icon: a.key === TERMINAL ? "terminal" : "plus", program: a.icon ? a : null, key: a.key, star: a.key === mine,
      run: () => launch(p, machine, rowsOf(space), a.key),
    }));
    // The project's own choice can become every project's.
    if (p.agent && p.agent !== global) {
      const name = this.agents.find((a) => a.key === p.agent)?.name ?? p.agent;
      items.push({ label: `Make ${name} the default everywhere`, icon: "check", line: true, run: () => {
        setGlobalAgent(p.agent);
        setShared(STORE, setProjectAgent(store(), machine, id, null));
      } });
    }
    return items;
  }

  // The star: the project's default is this agent (the global one again when it's that).
  star(key) {
    const { machine, id } = props();
    setShared(STORE, setProjectAgent(store(), machine, id, key === globalAgent() ? null : key));
  }

  choose(i) {
    const it = this.menuItems()[i];
    if (!it) return;
    closeOverlay(props().overlay);
    it.run();
  }

  pick(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFolder({ prompt: "Choose the project's folder" });
      if (picked) { this.path.set_value(picked); this.error = null; }
      cx.notify();
    });
  }

  submit(cx) {
    const p = props();
    // pane.rename with "" leaves the pane unnamed: the conversation's name shows again.
    // tab.rename with "" gives the tab its automatic name again: "Group" shows.
    if (p.role === "rename") {
      const name = this.name.value().trim();
      if (p.saved) setShared(STORE, renameSaved(store(), p.machine, p.project, p.saved, name));
      else if (p.tab) run("tab.rename", { id: p.tab, name });
      else run("pane.rename", { pane: p.pane, name });
      closeOverlay(p.overlay);
      return;
    }
    if (this.busy) return;
    const path = this.path.value().trim(), name = this.name?.value().trim() ?? "";
    if (!path) { this.error = "Type the folder's path."; cx.notify(); return; }
    const was = p.role === "edit" ? project(p.machine, p.id) : null;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      // An unchanged folder isn't asked for again (its machine may be away).
      const root = was && path === was.root ? was.root : await existing(path, p.machine);
      this.busy = false;
      if (!root) { this.error = `No folder at ${path}${p.machine ? ` on ${p.machine}` : ""}.`; cx.notify(); return; }
      if (taken(store(), p.machine, root, was?.id ?? null)) { this.error = "Another project has this folder."; cx.notify(); return; }
      setShared(STORE, was ? editProject(store(), p.machine, p.id, { name, root }) : addProject(store(), p.machine, root, { name }));
      closeOverlay(p.overlay);
    });
  }

  menuView(t, p) {
    const agentMenu = p.role === "agent-menu";
    const list = this.menuItems();
    if (agentMenu && !this.agents) return v_flex().id("project-menu").track_focus(this.handle).w_full().p(12).bg(t.popover).text_size(12.5).text_color(t.dim).child("Looking for agents…");
    return v_flex().id("project-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at);
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.notify();
      })
      .children(list.map((it, i) => v_flex()
        .when(Boolean(it.line), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`pm-${i}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click(() => this.choose(i))
          .child(icon(it.program, 14, t.muted) ?? svg(`mods/workspace-chrome/${it.icon}.svg`).size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().truncate().child(it.label))
          .when(Boolean(it.key), (el) => el.child(div().id(`pm-star-${i}`).flex_none().px(4).rounded(4)
            .text_color(it.star ? t.accent : t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(it.star ? "This project's default" : "Make it this project's default")
            .on_click((_e, cx) => { cx.stop_propagation(); this.star(it.key); cx.notify(); })
            .child(it.star ? "★" : "☆"))))));
  }

  // The rename dialog: one field, no hint (its placeholder is the conversation's name).
  renameView(t, p, button, field) {
    return v_flex().id("rename-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(20).gap(16).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Rename"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(field("Name", this.name, null))
      .child(h_flex().gap(8).justify_end()
        .child(button("rn-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(button("rn-save", "Save", true, (_e, cx) => this.submit(cx))));
  }

  render() {
    const t = theme(), p = props();
    if (["project-menu", "agent-menu", "tab-menu", "saved-menu"].includes(p.role)) return this.menuView(t, p);
    if (p.role === "save") return div().size_full().p(12).bg(t.popover).text_size(12.5).text_color(t.dim).child("Saving the conversation…");
    const edit = p.role === "edit";
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).flex_none().items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    const field = (label, input, hint, extra = null) => v_flex().gap(6)
      .child(div().text_size(12).font_medium().text_color(t.muted).child(label))
      .child(h_flex().gap(8)
        .child(div().flex_1().min_w(0).h(34).px(10).flex().items_center().rounded(8).border_1()
          .border_color(this.focus === input ? t.accent : t.input).bg(t.background)
          .child(Input.new(input).w_full().text_size(13).text_color(t.foreground)))
        .when(Boolean(extra), (el) => el.child(extra)))
      .when(Boolean(hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(hint)));
    if (p.role === "rename") return this.renameView(t, p, button, field);
    const choose = p.machine ? null : button("pd-choose", "Choose…", false, (_e, cx) => this.pick(cx));
    return v_flex().id("project-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .w_full().min_h(0).p(20).gap(16).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child(edit ? "Edit project" : p.machine ? `New project on ${p.machine}` : "New project"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(field("Name", this.name, edit ? "Empty goes back to the folder's name." : "Empty: the folder's name."))
      .child(field("Folder", this.path, p.machine ? `A path on ${p.machine}, such as ~/code/app.` : "Spaces working in it belong to the project; its + opens one there.", choose))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().pt(4).gap(8).justify_end()
        .child(button("pd-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(button("pd-save", this.busy ? "Checking…" : edit ? "Save" : "Add", true, (_e, cx) => this.submit(cx))));
  }
}

const open = (p, how) => openOverlay({ mod: "project-dock", ...how, props: p });
// A pane's name given with Rename, and what shows without one: its conversation's
// name (an agent), else its program's.
// Closes a pane, or its space when it's the last one there (see closeCommand).
export function closePane(pane) {
  const [name, args] = closeCommand(pane, panes(), spaces());
  run(name, args);
}

// Closes a group's tab, or its space when it's the last tab there (see closeTabCommand).
export function closeTab(tab) {
  const [name, args] = closeTabCommand(tab, spaces());
  run(name, args);
}

// A group's name given with Rename, and what shows without one.
export function tabNames(tab) {
  const c = spaces().flatMap((s) => s.tabs ?? []).find((x) => x.id === tab);
  return { name: c?.named ? c.name : "", placeholder: "Group" };
}

// dock-menu shows Save conversation for a Claude Code agent on this computer.
function savable(pane) {
  const a = agents().find((x) => x.pane === pane);
  const tab = panes().find((x) => x.pane === pane)?.tab;
  const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === tab));
  return isClaudeAgent(a) && Boolean(space) && !space.machine;
}

// A saved conversation's own name, and its conversation's (shown without one).
function savedNames({ machine, project: pid, saved }) {
  const e = (project(machine, pid)?.saved ?? []).find((x) => x.id === saved);
  return { name: e?.name ?? "", placeholder: e?.title ?? "" };
}

// The conversation Claude Code runs in a terminal: its foreground process's pid
// (hc get), then ~/.claude/sessions/<pid>.json for the id and folder. Saved in the
// project the pane's space was dragged into, else the one its repo or folder is in.
// Returns what the notification says.
async function saveFromPane(pane, terminal) {
  const r = await hc(["get", terminal, "--json"]).catch(() => null);
  let info = null;
  try { info = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch { /* none */ }
  const pid = info?.foreground?.pid;
  const conv = parseSession(pid ? await readTextFile(`${home()}/.claude/sessions/${pid}.json`).catch(() => null) : null);
  if (!conv?.folder) return "No Claude conversation found in this terminal.";
  const tab = panes().find((x) => x.pane === pane)?.tab;
  const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === tab));
  const machine = space?.machine ?? null;
  const git = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: conv.folder }).catch(() => null);
  const repo = git?.code === 0 ? repoRoot(git.stdout.trim()) : null;
  const s = store(), list = projectList(s, machine);
  const dragged = space ? placedOf(s, machine)[space.id] : null;
  const target = (dragged && list.find((x) => x.id === dragged)) || projectFor(list, { place: conv.folder, repo });
  if (!target) return `No project holds ${conv.folder}. Add it as a project first.`;
  const { name, placeholder } = paneNames(pane);
  const title = name || placeholder;
  const { store: next, added } = saveConversation(s, machine, target.id, { id: conv.id, title, folder: conv.folder }, Date.now());
  if (!added) return `Already saved in ${target.name}.`;
  setShared(STORE, next);
  return `Saved “${title}” in ${target.name}.`;
}

export function paneNames(pane) {
  const p = panes().find((x) => x.pane === pane), a = agents().find((x) => x.pane === pane);
  return { name: p?.name ?? "", placeholder: (a && session(a)) || p?.program?.name || "Terminal" };
}
// dock-menu's pane items, as when the terminal itself is right-clicked. Its height
// fits them: Rename, Save conversation (a local Claude agent only), Split right, Split
// down, Zoom, the right-click switch, Send back (a kept sub-agent only) and, after a
// line, Close pane.
export function openPaneMenu(pane, terminal) {
  const all = terminals();
  const term = all.find((x) => x.address === terminal);
  const parent = term?.parent && all.some((x) => x.address === term.parent);
  const items = 5 + (term ? 1 : 0) + (parent ? 1 : 0) + (savable(pane) ? 1 : 0);
  return openOverlay({ mod: "dock-menu", kind: "popup", width: 220, height: items * 31 + 9 + 10, props: { tab: "pane", target: { pane, terminal } } });
}
// Also opened by dock-menu (the terminal right-click menu's Rename): the same size there.
export const openRename = (pane) => open({ role: "rename", pane }, { kind: "dialog", width: 400, height: 210 });
export const openTabMenu = (tab) => open({ role: "tab-menu", tab }, { kind: "popup", width: 180, height: 90 });
export const openRenameTab = (tab) => open({ role: "rename", tab }, { kind: "dialog", width: 400, height: 210 });
export const openMenu = (machine, id, space = null) => open({ role: "project-menu", machine, id, space }, { kind: "popup", width: 200, height: 150 });
export const openAgents = (machine, id, space = null) => open({ role: "agent-menu", machine, id, space }, { kind: "popup", width: 260, height: 340 });
export const openEdit = (machine, id) => open({ role: "edit", machine, id }, { kind: "dialog", width: 460, height: 300 });
export const openSave = (pane, terminal) => open({ role: "save", pane, terminal }, { kind: "popup", width: 240, height: 44 });
export const openSavedMenu = (machine, pid, id) => open({ role: "saved-menu", machine, project: pid, id }, { kind: "popup", width: 180, height: 90 });
export const openRenameSaved = (machine, pid, saved) => open({ role: "rename", machine, project: pid, saved }, { kind: "dialog", width: 400, height: 210 });
export const openAdd = (machine) => open({ role: "add", machine }, { kind: "dialog", width: 460, height: 300 });
