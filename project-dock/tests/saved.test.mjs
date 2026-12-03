// node tests/saved.test.mjs: conversations saved under a project, and reopening them.
import { addProject, projectList, editProject, updateProject } from "../mod/projects.js";
import { SAVED_DAYS, parseSession, saveConversation, renameSaved, removeSaved, touchSaved, pruneSaved, savedOf, resumePlan, isClaudeAgent } from "../mod/saved.js";

let bad = 0, count = 0;
const check = (what, got, want) => {
  count++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { bad++; console.log(`FAIL ${what}:\n  got  ${g}\n  want ${w}`); }
};

const DAY = 86400000;
const A = "a83add9c-d9b1-4b9b-ba61-4ffb390da400", B = "0b6f1e2a-1111-4222-8333-444455556666";
let s = addProject({}, null, "/w/app", { name: "app" });
const app = () => projectList(s, null)[0];
const id = app().id;

// updateProject
check("update: unknown id, same store", updateProject(s, null, "nope", (p) => ({ ...p, x: 1 })), s);
check("update: same object, same store", updateProject(s, null, id, (p) => p), s);

// Saving
let r = saveConversation(s, null, id, { id: A, title: "Design", folder: "/w/app" }, 1000);
check("saved", r.added, true);
s = r.store;
check("entry", app().saved, [{ id: A, title: "Design", folder: "/w/app", savedAt: 1000 }]);
r = saveConversation(s, null, id, { id: A, title: "Other", folder: "/w/app" }, 2000);
check("duplicate: not added", r.added, false);
check("duplicate: same store", r.store, s);
s = saveConversation(s, null, id, { id: B, title: "Bug", folder: "/w/app/sub" }, 3000).store;
check("newest first", savedOf(app(), 3000).map((e) => e.id), [B, A]);
check("unknown project: nothing", saveConversation(s, null, "nope", { id: A, title: "x", folder: "/" }, 1).added, false);
check("other fields kept", [app().root, app().name], ["/w/app", "app"]);

// Rename, touch, remove
s = renameSaved(s, null, id, A, "Prompt panel");
check("renamed", savedOf(app(), 3000).find((e) => e.id === A).label, "Prompt panel");
s = renameSaved(s, null, id, A, "  ");
check("rename to empty: title again", savedOf(app(), 3000).find((e) => e.id === A).label, "Design");
check("rename to empty: no name left", "name" in app().saved.find((e) => e.id === A), false);
s = touchSaved(s, null, id, A, 5 * DAY);
check("touched", app().saved.find((e) => e.id === A).savedAt, 5 * DAY);
check("edit project keeps saved", projectList(editProject(s, null, id, { name: "Web" }), null)[0].saved.length, 2);
check("removed", savedOf(projectList(removeSaved(s, null, id, B), null)[0], 5000).map((e) => e.id), [A]);

// Expiry
check("30 days", SAVED_DAYS, 30);
check("29 days: kept", savedOf(app(), 3000 + 29 * DAY).length, 2);
check("31 days: hidden", savedOf(app(), 3000 + 31 * DAY).map((e) => e.id), [A]);
check("prune: nothing old, same store", pruneSaved(s, null, 3000 + 29 * DAY), s);
check("prune: drops expired", projectList(pruneSaved(s, null, 3000 + 31 * DAY), null)[0].saved.map((e) => e.id), [A]);
check("prune: other machine untouched", pruneSaved(s, "vps", 3000 + 31 * DAY), s);

// Reopening
const entry = app().saved.find((e) => e.id === B);
const known = [{ key: "claude", run: ["claude.exe"] }];
check("resume in the open space", resumePlan(app(), null, [{ w: { id: "s1", active: true }, g: null }], known, entry),
  ["tab.new", { space: "s1", folder: "/w/app/sub", argv: ["claude.exe", "--resume", B] }]);
check("resume in a new space", resumePlan(app(), null, [], [], entry),
  ["space.new", { name: "app", folder: "/w/app/sub", machine: "", argv: ["claude", "--resume", B] }]);

// Session files
check("session", parseSession(JSON.stringify({ pid: 1, sessionId: A, cwd: "D:\\w\\app" })), { id: A, folder: "D:\\w\\app" });
check("session: bad id", parseSession(JSON.stringify({ sessionId: "nope", cwd: "/w" })), null);
check("session: bad json", parseSession("{"), null);
check("session: empty", parseSession(null), null);

// Claude agents
check("claude by app", isClaudeAgent({ app: "Claude" }), true);
check("claude by program", isClaudeAgent({ program: { key: "claude-code" } }), true);
check("not codex", isClaudeAgent({ app: "codex" }), false);
check("nothing", isClaudeAgent(null), false);

console.log(bad ? `${bad} of ${count} failed` : `all ${count} passed`);
process.exit(bad ? 1 : 0);
