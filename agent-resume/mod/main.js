// agent-resume: after a reboot, Claude Code agents come back on the conversation they were on.
//
// Herdr's core keeps terminals alive while the app is closed, but a reboot loses them: each
// comes back at the same address as a plain shell in its last folder. This mod remembers, per
// terminal address, which Claude conversation runs there, and on start types
// `claude --resume <id>` into the terminals that came back as a shell.
//
// Saving is event-driven, not polled: it watches ~/.claude/sessions, where Claude Code writes
// <pid>.json on start, rewrites it on /clear and /resume, and removes it on exit. A burst of
// changes is read once, after QUIET ms. Terminal -> pid comes from `hc get` (cached).
//
// Like image-paste, the mod runs as a hidden 2x2 px window overlay kept across restarts
// (`keep`); opening it any other way only starts that listener and closes itself.

import { View, div } from "gpui-kit";
import { agents, checking, closeOverlay, hc, home, machines, notify, openOverlay, props, readTextFile, setShared, shared, watchFolder } from "herdr";
import { claudeAddresses, keepMissing, parseSession, resumeCommand, sameSaved, shouldResume } from "./resume.js";

const NAME = "agent-resume";
// { [address]: { session, cwd, shell } }: shell is the terminal's own pid (its shell).
const KEY = "agent-resume.claude";
const SESSIONS = `${home()}/.claude/sessions`;
const QUIET = 1500;
const READY_WAIT = 30000;
// How long a conversation stays saved after its Claude ends, so a shutdown keeps it.
const FORGET = 60000;

async function terminal(address) {
  try {
    const r = await hc(["get", address, "--json"]);
    return r.code === 0 ? JSON.parse(r.stdout) : null;
  } catch {
    return null;
  }
}

export default class AgentResume extends View {
  init(_props, cx) {
    if (checking()) return;
    const p = props() ?? {};
    if (p.role !== "listener") {
      openOverlay({
        mod: NAME,
        props: { role: "listener" },
        kind: "window",
        key: NAME,
        keep: true,
        frame: "none",
        width: 2,
        height: 2,
        at: { x: 0, y: 0 },
      });
      if (p.overlay) closeOverlay(p.overlay);
      return;
    }
    // address -> foreground pid of its Claude, so `hc get` runs only for new agents.
    this.pids = {};
    // address -> when its Claude went missing (see keepMissing).
    this.gone = {};
    cx.spawn(async (cx) => {
      await this.ready(cx);
      await this.restore();
      this.watch(cx);
    });
  }

  // This computer's layout has loaded, so terminals and agents are known.
  async ready(cx) {
    for (let waited = 0; waited < READY_WAIT; waited += 250) {
      const here = machines().find((m) => m.name === null);
      if (here && here.layout !== "loading") return;
      await cx.sleep(250);
    }
  }

  async restore() {
    const saved = shared(KEY) ?? {};
    let resumed = 0;
    for (const [address, entry] of Object.entries(saved)) {
      if (!shouldResume(entry, await terminal(address))) continue;
      const command = resumeCommand(entry.session);
      if (!command) continue;
      try {
        const r = await hc(["send", address, command]);
        if (r.code === 0) resumed++;
      } catch { /* the terminal went away meanwhile */ }
    }
    if (resumed) notify({ title: "agent-resume", body: `Reopened ${resumed} Claude conversation${resumed === 1 ? "" : "s"}` });
  }

  watch(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        await this.sync(cx);
        const folder = watchFolder(SESSIONS);
        const kick = new Promise((resolve) => { this.kick = resolve; });
        // A missing folder (Claude never ran) rejects: then only agent changes wake it.
        const which = await Promise.race([folder.then(() => "folder", () => kick), kick.then(() => "agents")]);
        if (which === "agents") folder.cancel();
        await cx.sleep(QUIET);
      }
    });
  }

  // Saves which conversation each local Claude agent is on. Unchanged when Herdr can't
  // be asked, so a hiccup never forgets a conversation.
  async sync(cx) {
    const next = {};
    for (const address of claudeAddresses(agents())) {
      const found = await this.lookup(address);
      if (found === undefined) return;
      if (found) next[address] = found;
    }
    for (const address of Object.keys(this.pids)) if (!(address in next)) delete this.pids[address];
    const keep = keepMissing(shared(KEY), next, this.gone, Date.now(), FORGET);
    if (!sameSaved(shared(KEY), keep)) setShared(KEY, keep);
    // Look again once the wait is over, to forget the ones that were really quit.
    if (Object.keys(this.gone).length && !this.recheck) {
      this.recheck = true;
      cx.spawn(async (cx) => {
        while (Object.keys(this.gone).length) {
          await cx.sleep(FORGET / 4);
          this.kick?.();
        }
        this.recheck = false;
      });
    }
  }

  // { session, cwd, shell } for an address, null when its Claude has no session file,
  // undefined when Herdr couldn't be asked. The pid is cached until its file is gone.
  async lookup(address) {
    const cached = this.pids[address];
    if (cached) {
      const s = await this.read(cached);
      if (s) return s;
    }
    const info = await terminal(address);
    if (!info) return undefined;
    if (!info.foreground?.pid) return null;
    const fresh = this.pids[address] = { pid: info.foreground.pid, shell: info.pid };
    return cached?.pid === fresh.pid ? null : this.read(fresh);
  }

  async read({ pid, shell }) {
    let text = null;
    try { text = await readTextFile(`${SESSIONS}/${pid}.json`); } catch { /* unreadable: none */ }
    const s = parseSession(text);
    return s ? { ...s, shell } : null;
  }

  // Reading agents() here re-renders this copy when they change: a Claude agent that
  // starts or ends wakes the save loop too.
  render() {
    const now = claudeAddresses(agents()).join(" ");
    if (this.kick && now !== this.agentsSeen) {
      this.agentsSeen = now;
      this.kick();
    }
    return div().size_full();
  }
}
