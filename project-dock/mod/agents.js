// A space's agents, under it in the sidebar as Orca shows them: a traffic light
// (red: needs you, amber: working, green: done, a ring: idle), the program and the
// session it's on, and how long it has been in that state. A click goes to it.
// Folded, the space's row says only the most urgent state (see main.js).
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run } from "herdr";
import { openPaneMenu, openTabMenu } from "./overlay.js";
import { groupPrograms } from "./projects.js";
import { session } from "./session.js";
import { duration, kidStatus } from "./agents-data.js";
export { duration, kidStatus, tree, byParent, hookSubs, joinSubs, sameApp } from "./agents-data.js";

// What a row says: "Pi · Fix login redirect", or the program alone.
export function label(a) {
  const name = a.program?.name || a.app || "Agent", s = session(a);
  return s ? { name, session: s } : { name, session: "" };
}

// The light: a filled dot for needs-you and done, a pulsing one while working, a ring idle.
export function light(status, t, size = 8) {
  const dot = div().size(size).flex_none().rounded(size / 2);
  if (status === "blocked") return dot.bg(t.blocked);
  if (status === "done") return dot.bg(t.done);
  if (status === "working") return dot.bg(t.working).loop("opacity", { from: 0.35, to: 1, period: 1200 });
  return dot.border(1.5).border_color(t.idle ?? t.dim);
}

// A program's icon: an svg in the theme's color when tinted, else its own image.
export function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// A row's X (on hover): closes its pane and ends its terminal. `close`: { shown,
// armed, hover(on, cx), click(cx) } from the sidebar; armed asks for a second click.
function closeButton(id, t, close) {
  return div().id(id).flex_none().p(2).rounded(4).cursor_pointer()
    .text_color(close.armed ? t.blocked : t.dim)
    .when(close.armed, (el) => el.bg(t.hover))
    .hover((st) => st.bg(t.hover).text_color(close.armed ? t.blocked : t.foreground))
    .tooltip(close.armed ? "Click again to close" : "Close")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); close.click(cx); })
    .child(svg("mods/workspace-chrome/x.svg").size(11));
}
const withClose = (el, id, t, close) => (close
  ? el.on_hover((on, cx) => close.hover(on, cx)).when(close.shown, (row) => row.child(closeButton(id, t, close)))
  : el);

// How far a row starts: under a project (`inset`), and one step more inside a
// group (`nested`: a split tab's, or Saved). Under a project, a row starts where a
// group's chevron does, so a group's rows read as its children.
const left = (inset, nested) => (inset ? 37 : 33) + (nested ? 16 : 0);
// Where a group's row starts: under a project, with the rows beside it; elsewhere
// its chevron sits before them.
const groupLeft = (inset) => (inset ? left(true, false) : left(false, false) - 14);

// A row that can be dragged to reorder its tab: `drag` { down(), decorate(el) } from
// the sidebar. down() runs on the row's own mouse-down, before it stops there.
const press = (drag) => (_e, cx) => { drag?.down(); cx.stop_propagation(); };
// A click is a press that went nowhere: no drag left behind (the click stops the
// mouse-up that would end it).
const tap = (drag, action) => (_e, cx) => { cx.stop_propagation(); drag?.cancel(cx); action(); };
const dragged = (el, drag) => (drag ? drag.decorate(el) : el);

// A group's row (a split tab's), over its panes: a chevron folding them, the most
// urgent state in it, one icon per program in it (none twice), its name when it has
// one, else "Group", and how many panes. A click shows the tab, right-click for its
// menu (Rename…, Close), and its X closes the whole tab.
export function tabRow(tab, ps, t, { inset = false, drag = null, close = null, folded = false, fold = null } = {}) {
  const icons = groupPrograms(ps).map((p) => icon(p, 13, t.muted) ?? svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted));
  const row = h_flex().id(`space-tab-${tab.id}`).h(24).flex_none().pl(groupLeft(inset)).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer()
    .when(tab.active, (el) => el.bg(t.selected))
    .when(!tab.active, (el) => el.hover((st) => st.bg(t.hover)))
    .on_mouse_down("left", press(drag))
    .on_click(tap(drag, () => run("tab.select", { id: tab.id })))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openTabMenu(tab.id); })
    .child(div().id(`space-tab-fold-${tab.id}`).flex_none().rounded(3).hover((st) => st.bg(t.hover))
      .tooltip(folded ? "Show its panes" : "Hide its panes")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); fold?.(cx); })
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).text_color(t.dim)))
    .child(tab.status ? light(tab.status, t) : div().w(8).flex_none())
    .child(h_flex().flex_none().gap(3).items_center().children(icons))
    .child(div().min_w(0).flex_1().truncate().text_color(tab.active ? t.foreground : t.muted).when(tab.active, (el) => el.font_medium())
      .child(tab.named ? tab.name : "Group"))
    .child(div().flex_none().text_size(11).text_color(t.dim).child(`${ps.length} panes`));
  return dragged(withClose(row, `space-tab-close-${tab.id}`, t, close), drag);
}

// One agent's row; `inset` matches its space's row inside a project.
export function agentRow(a, t, { inset = false, nested = false, since = 0, now = Date.now(), close = null, drag = null } = {}) {
  const { name, session: s } = label(a);
  const pic = icon(a.program, 13, t.muted);
  // Named by its conversation (as the Agents list does), else by its program; the
  // program shows as its icon and in the tooltip.
  // A name given with Rename (pane.rename) wins over the conversation's.
  const text = a.pane_name || s || name;
  const row = h_flex().id(`space-agent-${a.address}`).h(24).flex_none().pl(left(inset, nested)).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer()
    .tooltip(s ? `${name} · ${s}` : name)
    .when(a.focused, (el) => el.bg(t.selected))
    .when(!a.focused, (el) => el.hover((st) => st.bg(t.hover)))
    .on_mouse_down("left", press(drag))
    .on_click(tap(drag, () => run("pane.focus", { pane: a.pane })))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openPaneMenu(a.pane, a.address); })
    .child(light(a.status, t))
    .when(Boolean(pic), (el) => el.child(pic))
    // Armed: the row says how to close it, in place of its name.
    .when(Boolean(close?.armed), (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.blocked).child("Click × again to close")))
    // The focused one stands out: white and medium; the rest muted.
    .when(!close?.armed, (el) => el.child(div().min_w(0).flex_1().truncate().text_color(a.focused ? t.foreground : t.muted)
      .when(a.focused, (name) => name.font_medium()).child(text)))
    .when(since > 0 && !close?.armed, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - since))));
  return dragged(withClose(row, `space-agent-close-${a.address}`, t, close), drag);
}

const treeLines = (lines, t) => lines.map((l) => div().self_start().mt(-4).w(9).h(15).mr(3).flex_none()
  .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
  .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(5)));

const subBox = (id, t, inset, nested) => h_flex().id(id).h(22).flex_none().pl(left(inset, nested)).pr(8).items_center().rounded(6)
  .text_size(11.5).cursor_pointer().hover((st) => st.bg(t.hover))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation());

// A sub-agent's row under its parent's: tree lines, its light, what it runs.
// A terminal sub-agent (hc run) peeks open on a click; one an agent runs inside itself
// (from its hooks) has no terminal, so a click goes to its parent.
export function subRow(item, t, { inset = false, nested = false, listed, parent, now = Date.now() }) {
  const { lines } = item;
  if (item.hook) {
    const h = item.hook, pic = icon(parent?.program, 12, t.muted);
    return subBox(`space-hook-${parent?.address}-${h.app}-${h.id}`, t, inset, nested)
      .tooltip(`${parent?.program?.name || h.app} subagent${h.type ? `: ${h.type}` : ""}`)
      .on_click((_e, cx) => { cx.stop_propagation(); if (parent?.pane) run("pane.focus", { pane: parent.pane }); })
      .children(treeLines(lines, t))
      .child(div().mr(6).child(light("working", t, 7)))
      .when(Boolean(pic), (el) => el.child(div().mr(6).child(pic)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(h.type || "subagent"))
      .when(h.at > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - h.at))));
  }
  const { k } = item, pic = icon(k.program, 12, t.muted);
  return subBox(`space-sub-${k.address}`, t, inset, nested)
    .on_click((_e, cx) => { cx.stop_propagation(); run("terminal.peek", { terminal: k.address }); })
    .children(treeLines(lines, t))
    .child(div().mr(6).child(light(kidStatus(k, listed), t, 7)))
    .when(Boolean(pic), (el) => el.child(div().mr(6).child(pic)))
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(k.name || k.template || k.program?.name || k.address));
}

// A plain terminal's row (a shell, an editor: no agent in it), as an agent's without
// its light: what it runs and its title. A click goes to it.
export function shellRow(p, t, { inset = false, nested = false, close = null, drag = null } = {}) {
  const pic = icon(p.program, 13, t.muted) ?? svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted);
  const name = p.name || p.program?.name || "Terminal";
  const title = p.title && p.title !== name ? p.title : "";
  const row = h_flex().id(`space-shell-${p.pane}`).h(24).flex_none().pl(left(inset, nested)).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer()
    .when(p.focused, (el) => el.bg(t.selected))
    .when(!p.focused, (el) => el.hover((st) => st.bg(t.hover)))
    .on_mouse_down("left", press(drag))
    .on_click(tap(drag, () => run("pane.focus", { pane: p.pane })))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openPaneMenu(p.pane, p.terminal); })
    .child(div().w(8).flex_none())
    .child(pic)
    // Armed: the row says how to close it, as an agent's does.
    .when(Boolean(close?.armed), (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.blocked).child("Click × again to close")))
    .when(!close?.armed, (el) => el.child(div().flex_none().max_w(110).truncate().text_color(p.focused ? t.foreground : t.muted)
      .when(p.focused, (n) => n.font_medium()).child(name))
      .when(Boolean(title), (row) => row.child(div().flex_none().text_color(t.dim).child("·"))
        .child(div().min_w(0).flex_1().truncate().text_color(t.dim).child(title)))
      .when(!title, (row) => row.child(div().flex_1())));
  return dragged(withClose(row, `space-shell-close-${p.pane}`, t, close), drag);
}

// A project's Saved group (its first row, folded unless opened): a chevron, an icon,
// "Saved" and how many. A click folds or unfolds it.
export function savedGroupRow(key, n, t, { folded, fold }) {
  return h_flex().id(`saved-group-${key}`).h(24).flex_none().pl(groupLeft(true)).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer().text_color(t.muted).hover((st) => st.bg(t.hover))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); fold(cx); })
    .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
    .child(svg("mods/workspace-chrome/archive.svg").size(13).flex_none().text_color(t.muted))
    .child(div().min_w(0).flex_1().truncate().child("Saved"))
    .child(div().flex_none().text_size(11).text_color(t.dim).child(String(n)));
}

// A saved conversation's row, under its group: a history icon (not Claude's: nothing
// runs yet) one step further in than the agents' icons, so it reads as Saved's, and
// its name. A click
// reopens it in a new terminal, right-click has Rename… and Remove, its X removes it
// (on a second click, as any X).
export function savedRow(e, t, { open, menu, close = null } = {}) {
  const pic = svg("mods/project-dock/icons/history.svg").size(13).flex_none().text_color(t.dim);
  const row = h_flex().id(`saved-${e.id}`).h(24).flex_none().pl(left(true, true) + 16).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer().hover((st) => st.bg(t.hover))
    .tooltip(`Reopen in a new terminal · ${e.folder}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); open(); })
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); menu(); })
    .child(pic)
    .when(Boolean(close?.armed), (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.blocked).child("Click × again to remove")))
    .when(!close?.armed, (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.muted).child(e.label)));
  return withClose(row, `saved-close-${e.id}`, t, close);
}
