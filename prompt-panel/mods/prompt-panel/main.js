// Prompts: a side panel of reusable prompts. Each has a name and its text;
// favorites stay on top, a search box filters by name or text, and clicking a
// prompt pastes it into the focused terminal (the agent) without sending it.
// The list lives in this mod's localStorage (prompts.js).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { focused, panes, run, notify, theme } from "herdr";
import * as P from "./prompts.js";

const icon = (name) => `mods/prompt-panel/icons/${name}.svg`;

export default class PromptPanel extends View {
  init(_props, cx) {
    this.list = P.load(localStorage);
    this.query = "";
    this.form = null; // null: the list; { id }: the form, id null for a new prompt
    this.hovered = null;
    this.armed = null; // the prompt whose delete button reads "Sure?"
    this.lastTerminal = null; // the last focused terminal, for when this panel is a pane and has the focus
    this.search = InputState.new({ placeholder: "Search…" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    this.name = InputState.new({ placeholder: "Name" });
    this.name.on("change", (_e, cx) => cx.notify());
    this.name.on("submit", (_e, cx) => this.text.focus());
    this.text = TextareaState.new({ placeholder: "The prompt", rows: 10 });
    this.text.on("change", (_e, cx) => cx.notify());
    this.text.on("submit", (e, cx) => { if (e.secondary) this.submit(cx); });
  }

  // Every edit goes through prompts.js and is stored at once.
  commit(list) {
    this.list = list;
    P.save(localStorage, list);
  }

  openForm(prompt, cx) {
    this.form = { id: prompt?.id ?? null };
    this.name.set_value(prompt?.name ?? "");
    this.text.set_value(prompt?.text ?? "");
    this.name.focus();
    cx.notify();
  }

  closeForm(cx) {
    this.form = null;
    cx.notify();
  }

  draft() {
    return { name: this.name.value(), text: this.text.value() };
  }

  submit(cx) {
    const draft = this.draft();
    if (!this.form || !P.valid(draft)) return;
    const { id } = this.form;
    this.commit(id ? P.update(this.list, id, draft) : P.add(this.list, draft, P.newId()));
    this.closeForm(cx);
  }

  // The first click arms the button; the second, within 3 seconds, deletes.
  remove(prompt, cx) {
    if (this.armed === prompt.id) {
      this.armed = null;
      this.commit(P.remove(this.list, prompt.id));
    } else {
      this.armed = prompt.id;
      cx.timer.after(3000, (cx) => { if (this.armed === prompt.id) { this.armed = null; cx.notify(); } });
    }
    cx.notify();
  }

  // The terminal to paste into: the focused one, else the last one focused
  // while it's still open (opened as a pane, this panel takes the focus).
  target() {
    const now = focused()?.terminal;
    if (now) return (this.lastTerminal = now);
    const last = this.lastTerminal;
    return last && panes().some((p) => p.terminal === last) ? last : null;
  }

  // Pastes into the agent's terminal and leaves it unsent. The keyboard goes
  // back to that terminal first: Herdr pastes where the keyboard is.
  paste(prompt, cx) {
    cx.write_to_clipboard(prompt.text);
    const terminal = this.target();
    if (!terminal) {
      notify({ title: "No terminal to paste into", body: "The prompt is on the clipboard.", level: "warning", timeout: 3000 });
      return;
    }
    run("pane.focus", { terminal });
    run("terminal.paste");
    notify({ title: `Pasted: ${prompt.name}`, level: "success", timeout: 2000 });
  }

  // --- drawing ----------------------------------------------------------------

  iconButton(id, name, tip, onClick, t, { color, danger } = {}) {
    const armed = this.armed !== null && id === `del-${this.armed}`;
    return h_flex().id(id).h(22).min_w(22).px(armed ? 6 : 4).gap(4).flex_none().items_center().justify_center().rounded(5)
      .text_size(12).text_color(armed || danger ? t.ansi1 : color ?? t.muted).tooltip(tip).cursor_pointer()
      .when(armed, (e) => e.bg(t.ansi1 + "22"))
      .hover((s) => s.bg(t.hover).text_color(armed || danger ? t.ansi1 : color ?? t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg(icon(name)).size(13).flex_none())
      .when(armed, (e) => e.child("Sure?"));
  }

  button(id, label, onClick, t, { primary, disabled } = {}) {
    return h_flex().id(id).h(26).px(12).flex_none().items_center().rounded(6).border_1().text_size(12)
      .border_color(primary && !disabled ? t.solid : t.border)
      .bg(primary && !disabled ? t.solid : t.raised)
      .text_color(disabled ? t.dim : primary ? t.solid_foreground : t.foreground)
      .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_click((_e, cx) => { if (!disabled) onClick(cx); })
      .child(label);
  }

  row(prompt, t) {
    const id = prompt.id, open = this.hovered === id || this.armed === id;
    return h_flex().id(`row-${id}`).flex_none().px(6).py(5).gap(6).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("Click to paste into the agent")
      .on_hover((h, cx) => { if (h) this.hovered = id; else if (this.hovered === id) this.hovered = null; cx.notify(); })
      .on_click((_e, cx) => this.paste(prompt, cx))
      .child(this.iconButton(`fav-${id}`, prompt.favorite ? "star-filled" : "star", prompt.favorite ? "Remove from favorites" : "Add to favorites",
        (cx) => { this.commit(P.toggleFavorite(this.list, id)); cx.notify(); }, t, { color: prompt.favorite ? t.ansi3 : t.dim }))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_color(t.foreground).child(prompt.name))
        .child(div().truncate().text_size(11).text_color(t.dim).child(P.preview(prompt.text))))
      .when(open, (e) => e
        .child(this.iconButton(`edit-${id}`, "pencil", "Edit", (cx) => this.openForm(prompt, cx), t))
        .child(this.iconButton(`del-${id}`, "trash", "Delete", (cx) => this.remove(prompt, cx), t, { danger: true })));
  }

  listView(t) {
    const shown = P.visible(this.list, this.query);
    const empty = !this.list.length ? "No prompts yet" : !shown.length ? "No matches" : null;
    return v_flex().flex_1().min_h(0)
      .child(h_flex().id("search").mx(8).my(6).px(8).h(28).flex_none().gap(6).items_center().rounded(6).border_1().border_color(t.border).bg(t.raised)
        .child(svg(icon("search")).size(13).flex_none().text_color(t.dim))
        .child(Input.new(this.search).flex_1().text_size(12).text_color(t.foreground)))
      .child(v_flex().id("prompt-list").flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(6)
        .children(shown.map((prompt) => this.row(prompt, t)))
        .when(Boolean(empty), (e) => e.child(div().p(8).text_color(t.dim).child(empty))));
  }

  formView(t) {
    const label = (text) => div().text_size(11).text_color(t.muted).child(text);
    return v_flex().id("prompt-form").flex_1().min_h(0).p(10).gap(6)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.closeForm(cx); cx.stop_propagation(); } })
      .child(label("Name"))
      .child(div().id("form-name").flex_none().rounded(6).border_1().border_color(t.border).bg(t.raised).px(8).py(4)
        .child(Input.new(this.name).w_full().text_size(13).text_color(t.foreground)))
      .child(label("Prompt"))
      .child(div().id("form-text").flex_1().min_h(120).rounded(6).border_1().border_color(t.border).bg(t.raised).px(8).py(4)
        .child(Textarea.new(this.text).size_full().text_size(12).text_color(t.foreground).font_family("JetBrains Mono")))
      .child(h_flex().flex_none().gap(8).justify_end().pt(4)
        .child(this.button("cancel", "Cancel", (cx) => this.closeForm(cx), t))
        .child(this.button("save", "Save", (cx) => this.submit(cx), t, { primary: true, disabled: !P.valid(this.draft()) })));
  }

  render(cx) {
    this.target();
    const t = theme();
    const title = !this.form ? "Prompts" : this.form.id ? "Edit prompt" : "New prompt";
    return v_flex().id("prompt-panel").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13)
      .child(h_flex().h(36).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().font_semibold().child(title))
        .when(!this.form, (e) => e.child(this.iconButton("add", "plus", "New prompt", (cx) => this.openForm(null, cx), t))))
      .child(this.form ? this.formView(t) : this.listView(t));
  }
}
