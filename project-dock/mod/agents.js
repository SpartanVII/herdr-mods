// A space's agents, under it in the sidebar as Orca shows them: a traffic light
// (red: needs you, amber: working, green: done, a ring: idle), the program and the
// session it's on, and how long it has been in that state. A click goes to it.
// Folded, the space's row says only the most urgent state (see main.js).
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run } from "herdr";
import { openPaneMenu } from "./overlay.js";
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

function icon(p, size, color) {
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

// One agent's row; `inset` matches its space's row inside a project.
export function agentRow(a, t, { inset = false, since = 0, now = Date.now(), close = null } = {}) {
  const { name, session: s } = label(a);
  const pic = icon(a.program, 13, t.muted);
  // Named by its conversation (as the Agents list does), else by its program; the
  // program shows as its icon and in the tooltip.
  // A name given with Rename (pane.rename) wins over the conversation's.
  const text = a.pane_name || s || name;
  const row = h_flex().id(`space-agent-${a.address}`).h(24).flex_none().pl(inset ? 51 : 33).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer()
    .tooltip(s ? `${name} · ${s}` : name)
    .when(a.focused, (el) => el.bg(t.selected))
    .when(!a.focused, (el) => el.hover((st) => st.bg(t.hover)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); run("pane.focus", { pane: a.pane }); })
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openPaneMenu(a.pane); })
    .child(light(a.status, t))
    .when(Boolean(pic), (el) => el.child(pic))
    // Armed: the row says how to close it, in place of its name.
    .when(Boolean(close?.armed), (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.blocked).child("Click × again to close")))
    .when(!close?.armed, (el) => el.child(div().min_w(0).flex_1().truncate().text_color(a.status === "idle" ? t.muted : t.foreground).child(text)))
    .when(since > 0 && !close?.armed, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - since))));
  return withClose(row, `space-agent-close-${a.address}`, t, close);
}

const treeLines = (lines, t) => lines.map((l) => div().self_start().mt(-4).w(9).h(15).mr(3).flex_none()
  .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
  .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(5)));

const subBox = (id, t, inset) => h_flex().id(id).h(22).flex_none().pl(inset ? 51 : 33).pr(8).items_center().rounded(6)
  .text_size(11.5).cursor_pointer().hover((st) => st.bg(t.hover))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation());

// A sub-agent's row under its parent's: tree lines, its light, what it runs.
// A terminal sub-agent (hc run) peeks open on a click; one an agent runs inside itself
// (from its hooks) has no terminal, so a click goes to its parent.
export function subRow(item, t, { inset = false, listed, parent, now = Date.now() }) {
  const { lines } = item;
  if (item.hook) {
    const h = item.hook, pic = icon(parent?.program, 12, t.muted);
    return subBox(`space-hook-${parent?.address}-${h.app}-${h.id}`, t, inset)
      .tooltip(`${parent?.program?.name || h.app} subagent${h.type ? `: ${h.type}` : ""}`)
      .on_click((_e, cx) => { cx.stop_propagation(); if (parent?.pane) run("pane.focus", { pane: parent.pane }); })
      .children(treeLines(lines, t))
      .child(div().mr(6).child(light("working", t, 7)))
      .when(Boolean(pic), (el) => el.child(div().mr(6).child(pic)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(h.type || "subagent"))
      .when(h.at > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - h.at))));
  }
  const { k } = item, pic = icon(k.program, 12, t.muted);
  return subBox(`space-sub-${k.address}`, t, inset)
    .on_click((_e, cx) => { cx.stop_propagation(); run("terminal.peek", { terminal: k.address }); })
    .children(treeLines(lines, t))
    .child(div().mr(6).child(light(kidStatus(k, listed), t, 7)))
    .when(Boolean(pic), (el) => el.child(div().mr(6).child(pic)))
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(k.name || k.template || k.program?.name || k.address));
}

// A plain terminal's row (a shell, an editor: no agent in it), as an agent's without
// its light: what it runs and its title. A click goes to it.
export function shellRow(p, t, { inset = false, close = null } = {}) {
  const pic = icon(p.program, 13, t.muted) ?? svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted);
  const name = p.name || p.program?.name || "Terminal";
  const title = p.title && p.title !== name ? p.title : "";
  const row = h_flex().id(`space-shell-${p.pane}`).h(24).flex_none().pl(inset ? 51 : 33).pr(8).gap(7).items_center().rounded(6)
    .text_size(12).cursor_pointer()
    .when(p.focused, (el) => el.bg(t.selected))
    .when(!p.focused, (el) => el.hover((st) => st.bg(t.hover)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); run("pane.focus", { pane: p.pane }); })
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openPaneMenu(p.pane); })
    .child(div().w(8).flex_none())
    .child(pic)
    // Armed: the row says how to close it, as an agent's does.
    .when(Boolean(close?.armed), (el) => el.child(div().min_w(0).flex_1().truncate().text_color(t.blocked).child("Click × again to close")))
    .when(!close?.armed, (el) => el.child(div().flex_none().max_w(110).truncate().text_color(t.muted).child(name))
      .when(Boolean(title), (row) => row.child(div().flex_none().text_color(t.dim).child("·"))
        .child(div().min_w(0).flex_1().truncate().text_color(t.dim).child(title)))
      .when(!title, (row) => row.child(div().flex_1())));
  return withClose(row, `space-shell-close-${p.pane}`, t, close);
}
