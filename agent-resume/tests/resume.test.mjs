// node tests/resume.test.mjs: which Claude conversations are saved, and which come back.
import { isClaude, parseSession, resumeCommand, shouldResume, claudeAddresses, keepMissing, sameSaved } from "../mod/resume.js";

let bad = 0, count = 0;
const check = (what, got, want) => {
  count++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { bad++; console.log(`FAIL ${what}:\n  got  ${g}\n  want ${w}`); }
};

const ID = "5860656b-25d9-4ae8-8bce-2060c4a611d2";

// The process in a pane is Claude Code: by its name, else by its path.
check("claude.exe", isClaude({ name: "claude.exe", argv: [] }), true);
check("claude", isClaude({ name: "claude", argv: [] }), true);
check("by path", isClaude({ name: "node.exe", argv: ["C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js"] }), true);
check("powershell", isClaude({ name: "powershell.exe", argv: ["powershell.exe"] }), false);
check("no process", isClaude(null), false);

// ~/.claude/sessions/<pid>.json: its conversation and folder.
check("session file", parseSession(JSON.stringify({ pid: 1, sessionId: ID, cwd: "C:\\w\\app" })), { session: ID, cwd: "C:\\w\\app" });
check("not json", parseSession("{oops"), null);
check("absent", parseSession(null), null);
check("no id", parseSession(JSON.stringify({ cwd: "C:\\w" })), null);
check("id not a uuid", parseSession(JSON.stringify({ sessionId: "x; rm -rf ~", cwd: "C:\\w" })), null);

// What is typed in the shell: only a real conversation id.
check("resume command", resumeCommand(ID), `claude --resume ${ID}`);
check("unsafe id", resumeCommand("abc & calc"), null);

// A saved conversation comes back only where the core gave the terminal a new shell.
const entry = { session: ID, cwd: "C:\\w", shell: 100 };
const shell = { state: "live", pid: 200, foreground: { name: "powershell.exe", argv: ["powershell.exe"] } };
check("lost and back as a shell", shouldResume(entry, shell), true);
check("same shell: claude was quit, not lost", shouldResume(entry, { ...shell, pid: 100 }), false);
check("already running claude", shouldResume(entry, { ...shell, foreground: { name: "claude.exe", argv: [] } }), false);
check("terminal finished", shouldResume(entry, { ...shell, state: "finished" }), false);
check("terminal gone", shouldResume(entry, null), false);
check("broken entry", shouldResume({ shell: 100 }, shell), false);

// The Claude agents on this computer (another machine's have "<machine>/" in front).
const agent = (address, app, key) => ({ address, app, program: { key } });
check("claude agents here", claudeAddresses([
  agent("t1", "claude-code", "claude"),
  agent("t2", "codex", "codex"),
  agent("t3", null, "claude"),
  agent("vps/t4", "claude-code", "claude"),
]), ["t1", "t3"]);

// A conversation whose Claude ended stays saved for a while: a shutdown ends them all first.
const a = { session: ID, cwd: "a", shell: 1 }, b = { session: ID, cwd: "b", shell: 2 };
const gone = {};
check("shutdown: all kept", keepMissing({ t1: a, t2: b }, {}, gone, 1000, 60000), { t1: a, t2: b });
check("one came back", keepMissing({ t1: a, t2: b }, { t2: b }, gone, 30000, 60000), { t2: b, t1: a });
check("only the other is missing", gone, { t1: 1000 });
check("quit: forgotten after the wait", keepMissing({ t1: a, t2: b }, { t2: b }, gone, 61000, 60000), { t2: b });
check("nothing missing", gone, {});
check("new conversation replaces the old one", keepMissing({ t1: a }, { t1: b }, gone, 0, 60000), { t1: b });
check("nothing saved, nothing running", keepMissing(undefined, {}, gone, 0, 60000), {});

// Saved only when something changed.
check("same", sameSaved({ t1: { session: ID, cwd: "a", shell: 1 } }, { t1: { session: ID, cwd: "a", shell: 1 } }), true);
check("other session", sameSaved({ t1: { session: ID, cwd: "a", shell: 1 } }, { t1: { session: "x", cwd: "a", shell: 1 } }), false);
check("nothing saved yet", sameSaved(undefined, {}), true);

console.log(`${count - bad}/${count} passed`);
if (bad) process.exit(1);
