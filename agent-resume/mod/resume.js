// What agent-resume decides, without touching Herdr: which Claude Code conversation
// each terminal is on, and which terminals get theirs back after the core lost them.
//
// Claude Code writes ~/.claude/sessions/<pid>.json while it runs ({ pid, sessionId,
// cwd, ... }) and rewrites sessionId on /clear and /resume; Herdr's core reports
// each terminal's foreground process (`hc get <t> --json` -> foreground.pid).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The foreground process is Claude Code: claude(.exe), or a path inside its package.
export function isClaude(fg) {
  if (!fg) return false;
  if (/^claude(\.exe)?$/i.test(String(fg.name ?? ""))) return true;
  return (fg.argv ?? []).some((a) => /[\\/]@anthropic-ai[\\/]claude-code[\\/]/i.test(String(a)));
}

// A session file's conversation id and folder, or null when it holds none.
export function parseSession(text) {
  if (!text) return null;
  let s;
  try { s = JSON.parse(text); } catch { return null; }
  if (!UUID.test(String(s?.sessionId ?? ""))) return null;
  return { session: s.sessionId, cwd: s.cwd ?? null };
}

// What is typed into the shell to reopen a conversation; only for a real id.
export function resumeCommand(id) {
  return UUID.test(String(id ?? "")) ? `claude --resume ${id}` : null;
}

// `entry`: what was saved for an address ({ session, cwd, shell }); `info`: that
// terminal now (`hc get --json`), or null when it is gone. A lost terminal comes
// back at the same address with a new shell, so a different shell pid means the
// core lost it; the same pid means Claude was quit by hand while Herdr was closed.
export function shouldResume(entry, info) {
  if (!entry || !UUID.test(String(entry.session ?? "")) || !info) return false;
  if (info.state !== "live") return false;
  if (info.pid === entry.shell) return false;
  return !isClaude(info.foreground);
}

// The Claude agents on this computer, from agents(); another machine's addresses
// carry a "<machine>/" prefix and are left alone.
export function claudeAddresses(list) {
  return (list ?? [])
    .filter((a) => !String(a.address).includes("/"))
    .filter((a) => a.app === "claude-code" || a.program?.key === "claude")
    .map((a) => a.address);
}

const norm = (m) => JSON.stringify(Object.keys(m ?? {}).sort().map((k) => [k, m[k].session, m[k].cwd, m[k].shell]));
export const sameSaved = (a, b) => norm(a) === norm(b);

// What to save: `next` (the conversations running now) plus the saved ones that went
// missing less than `wait` ms ago. A shutdown ends Claude and its terminals while Herdr
// is still running; forgetting them at once would leave nothing to resume after it.
// `gone` ({ [address]: when it went missing }) is the caller's, updated here.
export function keepMissing(saved, next, gone, now, wait) {
  const out = { ...next };
  for (const address of Object.keys(gone)) if (address in next || !(address in (saved ?? {}))) delete gone[address];
  for (const [address, entry] of Object.entries(saved ?? {})) {
    if (address in next) continue;
    gone[address] ??= now;
    if (now - gone[address] < wait) out[address] = entry;
    else delete gone[address];
  }
  return out;
}
