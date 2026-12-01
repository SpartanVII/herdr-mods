# vcs-panel

Side-panel VCS client for Herdr that works with git and Mercurial, forked from aBER0724/herdr-git-changes.
Branch: `feat/vcs-panel` · Delivery: ask-on-risk · Test runner: `node` (`npm test` inside `vcs-panel/`).

## Specs

- **S1** Import aBER0724/herdr-git-changes (MIT) as a new folder `vcs-panel/` inside this repo, keeping its LICENSE, NOTICE and LICENSES. User: "tiene mas sentido como nueva carpeta dentro del repo no?"
- **S2** Move every `exec("git", ...)` call of the panel behind a common backend interface, so the panel does not know which VCS runs underneath. The backend always receives the repo root explicitly (it must not assume the focused pane), so a later group/multi-repo layer can choose the root. Existing git behavior must not change.
- **S3** (later) Mercurial backend: `hg status`, `hg diff --git`, commit with selected files (no staging area), `shelve` instead of stash, `hg log -T` for the graph, branches/bookmarks, pull/push.
- **S4** (later) Detect git vs hg per repo and handle the user's project layout: a group folder containing several hg repos. User: "cada proyecto es un grupo que dentro tiene otros hg dentro de el". Design deferred by the user: "esto lo podemos ver más adelante".

## Tasks

| ID | Specs | Route | Status | Evidence |
|---|---|---|---|---|
| T1 | S1 | inline | done | commit `chore(vcs-panel): importa herdr-git-changes…`; `diff -rq` identical to upstream |
| T2 | S2 | inline | done (11045d8) | RED: tests/vcs.test.mjs (module missing, then "panel.js calls exec directly"); GREEN: npm test 18+5+17 passed |
| T3 | S3 | inline | done (feat(vcs-panel): añade un backend de Mercurial…) | RED: tests/hg.test.mjs (exports missing); GREEN: npm test 18+5+17+20 passed (hg end-to-end UI test included) |
| T4 | S4 | inline | pending | |

## Log

- **L1** (2026-11-30) User: "Si me parece correcto empezar por los puntos 1 y 2 pero me gustaria saber como vamos a gestionar lo de tener varios hg anidados como hemos mencionado al principio pero esto lo podemos ver más adelante no? O mejor ahora?"
- **L2** Base chosen: aBER0724/herdr-git-changes @ 94bacefc (2026-11-05) over surrogo (surrogo = aBER + ~3.9k LOC of extras, many Windows-incompatible). Possible later cherry-pick from surrogo: `syntax.js` (C#/HTML highlighting).
- **L3** Decision: multi-repo group handling deferred to T4; T2 keeps the repo root an explicit backend input so T4 stays open.
- **L4** Upstream tests/ui.test.mjs failed on Windows (3 FAIL + hang at the amend test): the test compared backslash temp paths with git's forward-slash root. Normalizing the test's paths to `/` makes all 17 pass on the upstream code and on T2's code (identical ok/FAIL sets, differential run in a scratch copy).
- **L6** (2026-11-30) User: "estaria bien que en la configuracion de nuestro mod pusiera lo de poner changes en el shared.json si no lo pone ya". Done: Panel.init appends "changes" to shared "workspace.panels" when that list exists and lacks it (unset = Herdr default, left alone). Tests in ui.test.mjs; README documents opening the panel once. Removed RECIPE.md and preview.png at the user's request.
- **L7** T3: `hg.js` (parsers/flags) + `hgBackend` and `detect` in vcs.js. No staging: the backend keeps per-repo picks in memory; commit = addremove picked new/missing files + `hg commit -- files`; nothing picked = commit tracked (missing files removed first). Shelve for stash, `hg update` for branches/bookmarks, `hg resolve -m` for conflicts. `detect` picks the nearest repo (git or hg). Found: `hg resolve -Tjson` reports mergestatus "U" uppercase; `hg purge` needs `--no-confirm`; herdr exec has no env option, so no HGPLAIN (templates/JSON used instead). Every refresh now also runs `hg root` (~200 ms on Windows) to detect. Hung hg processes seen during testing were not killed (could be TortoiseHg's); test helpers now have 20 s timeouts.
- **L5** T2 seam: `mods/git-changes/vcs.js` `gitBackend(exec)` exposes root/read/log/lastMessage/branches/diffContext/diffLines/run and `ops` (argv builders). panel.js, diff.js and history.js no longer call exec. Pure helpers stay in git.js. Next: T3 hg backend implementing the same shape.
