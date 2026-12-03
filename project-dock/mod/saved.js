// Claude conversations saved under a project, reopened with `claude --resume <id>`.
// They live in the project's entry of the projects store:
//   saved: [{ id, title, name?, folder, savedAt }], newest first.
// `title` is the conversation's name when saved, `name` one given with Rename,
// `folder` where the conversation runs (resume only finds it there). Claude Code
// deletes conversations after 30 days without activity; `savedAt` is set on save
// and on each reopen from the sidebar, and an entry older than that is dropped.
import { updateProject, projectList, launchPlan } from "./projects.js";

export const SAVED_DAYS = 30;
const DAY = 86400000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const live = (e, now) => now - e.savedAt <= SAVED_DAYS * DAY;

// A ~/.claude/sessions/<pid>.json file's conversation id and folder, or null.
export function parseSession(text) {
  if (!text) return null;
  let s;
  try { s = JSON.parse(text); } catch { return null; }
  if (!UUID.test(String(s?.sessionId ?? ""))) return null;
  return { id: s.sessionId, folder: s.cwd ?? null };
}

// Whether an agent (or a pane) is Claude Code, from what it reports.
export function isClaudeAgent(a) {
  return [a?.app, a?.program?.key].some((k) => /^claude(-code)?$/i.test(String(k ?? "")));
}

const withSaved = (store, machine, projectId, fn) =>
  updateProject(store, machine, projectId, (p) => {
    const saved = fn(p.saved ?? []);
    return saved === p.saved ? p : { ...p, saved };
  });

const mapEntry = (list, id, fn) => (list.some((e) => e.id === id) ? list.map((e) => (e.id === id ? fn(e) : e)) : list);

// Saved at the top of the project's list; one already there is left as it is.
export function saveConversation(store, machine, projectId, { id, title, folder }, now) {
  const p = projectList(store, machine).find((x) => x.id === projectId);
  if (!p || (p.saved ?? []).some((e) => e.id === id)) return { store, added: false };
  return { store: withSaved(store, machine, projectId, (list) => [{ id, title, folder, savedAt: now }, ...list]), added: true };
}

// A name of its own; an empty one goes back to the conversation's title.
export function renameSaved(store, machine, projectId, id, name) {
  const n = String(name ?? "").trim();
  return withSaved(store, machine, projectId, (list) => mapEntry(list, id, ({ name: _old, ...e }) => (n ? { ...e, name: n } : e)));
}

export function removeSaved(store, machine, projectId, id) {
  return withSaved(store, machine, projectId, (list) => (list.some((e) => e.id === id) ? list.filter((e) => e.id !== id) : list));
}

// Reopened now: its 30 days start again, and it moves to the top.
export function touchSaved(store, machine, projectId, id, now) {
  return withSaved(store, machine, projectId, (list) => {
    const e = list.find((x) => x.id === id);
    return e ? [{ ...e, savedAt: now }, ...list.filter((x) => x.id !== id)] : list;
  });
}

// Expired entries out of every project of the machine; the same store when none.
export function pruneSaved(store, machine, now) {
  let s = store;
  for (const p of projectList(store, machine)) {
    if ((p.saved ?? []).every((e) => live(e, now))) continue;
    s = withSaved(s, machine, p.id, (list) => list.filter((e) => live(e, now)));
  }
  return s;
}

// A project's saved conversations still alive, with the name a row shows.
export function savedOf(project, now) {
  return (project?.saved ?? []).filter((e) => live(e, now)).map((e) => ({ ...e, label: e.name || e.title }));
}

// What reopens a saved conversation: the project's + for claude (a tab in its open
// space, else a new space), started in the conversation's folder with --resume.
export function resumePlan(project, machine, rows, known, entry) {
  const [name, args] = launchPlan(project, machine, rows, known, "claude");
  return [name, { ...args, folder: entry.folder || project.root, argv: [...args.argv, "--resume", entry.id] }];
}
