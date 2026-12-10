# Dual-Agent Handoff Log (Antigravity <-> Claude Code)

Keep this file under 60 lines (gate warns above 80 lines; never delete the required section headings). Append checkpoint usage, LLM spend, and milestone history to `docs/AGENT-LOG.md`.

## Current Milestone & Live Links
- **Checkpoint / Phase:** CP2 merged to `main` (`25b52bc` / `9eada62`); CI `verify.yml` run `48453997600` green on `main`. `judge-auditor` CP2 scored 31/50 (see `docs/AGENT-LOG.md`); `rc-2` tagged with user waiver (remaining judge-auditor P0s deferred to CP3: production sharing link, video + Devpost, fictional-name accounts, storyboard re-base). CP3 work order issued.
- **Last Gate (`bash scripts/verify.sh`):** PASS on `main` (2026-12-10, step 1b): 34/34 smoke (`tests/smoke/`, 58/58 incl. worktree), `bench --check` 5/5 (p50=0.123ms p95=0.252ms), root + `frontend/` build clean, `forge lint` 0 issues. · **Tag:** `rc-2`
- **Active Work Order (`docs/plans/`):** `docs/plans/cp3-freeze.md` (`active`, step 1b complete, awaiting Claude review before steps 1–2). `cp2-live-adapter.md` and `cp1-walking-skeleton.md` are `done`.
- **Live / Demo Target:** `https://one-atlas-ecqa.atlassian.net` (`PLAT-33259`, `FIN-1`, Confluence `SGP` page `4096001`, `development` v2.10.0; live `FIN-1`/`FIN-2`/`FIN-3` all show **Live Atlassian**; SGP page `4096001` is now v4 with T-4.2 = $7,800,000, so FIN-1 reads BLOCKED) · **GitHub:** `https://github.com/r-rai/codegeist-2026` (private) · **Local Demo:** `localhost:5173`
- **Sponsor / Model API Ping:** `docs/probes/cp1-capability-probe.json` complete (`api.asApp()` `jiraIssue` 200 / `373.3ms`, `confluencePages` 200 / `318.3ms`, `SignetGate Auditor` Rovo Chat + `verify-approval` PASS). Product LLM spend is $0.

## Active 3-Worker Swarm Locks (Prefer Antigravity `/swarm` with `workspace: "share"`)
Event override: `src/` holds Forge handlers + kernel (`src/engine/`) and belongs to **Worker 1**, not Worker 2 (SPEC §4).
- **Worker 1 (`src/`, `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`):** [CP3 step 1b code fixes (4 P0 + hydrate comments), then steps 1–2: scope + `rovo:mcp` lock (recommend drop), clean `frontend` build, `forge deploy -e production`; user enables the sharing link]
- **Worker 2 (`frontend/` only, incl. its `package.json` + lockfile):** [CP3 step 1b: Refresh guard + `reqSeqRef`, linear slider fallback; then P0 fixes only if steps 4–5 find panel defects]
- **Worker 3 (`seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate workflows, `docs/assets/`, `README.md`):** [CP3 step 1b `tests/smoke/handlers.test.ts`; steps 4–7: fresh-site install + `docs/probes/cp3-fresh-install.json` (Worker 1 path, Worker 3 drives), README fixes, `01/02/03/04` captures, `docs/DEMO-SCRIPT.md`, `/tmp/fresh-check` quickstart]

## Requests (Cross-Lock Edits — Owner Applies & Deletes Line)
None.

## Recent Decisions & Changed Files
- [CP3 step 1b review] Claude approved step 1b (gate 34/34, bench 5/5, lint 0) and fixed on `claude/cp3-freeze`: the panel "No approvals recorded" now keys on `scenario.approvals.length` (approvedVersion 0 also means approvals older than every loaded version); the extra comment fetch is newest-first and falls back to embedded comments on failure. Needs ff-merge to `main`, a push and green CI before `rc-3`; `development` still runs v2.10.0 without these.
- [CP3 step 1b] Landed Worker 1/2/3 P0/P1/P2 fixes (`1c72b22`, `a22956b`, `e7baf09`), deployed `development` v2.10.0, and verified live `FIN-1` (BLOCKED), `FIN-2` (BLOCKED + Honeychecker TRIPPED), `FIN-3` (VERIFIED + Early Cutoff). **Escalation-tag rule:** violated clauses' escalation tags require an approver holding `D+:<tag>` (`heldPlus`), never an issue `int:` label (narrows SPEC §3 `I_dst'` reading for escalation tags). **#3b decision (user):** kept baseline `destination.integrity` (`srcIntegrity || heldPlus`) and documented it in `README.md`.
- [CP2 close-out] (1) `rovo:mcp` listing: the Rovo Studio tool picker shows only the `Verify Approval` action, with no SignetGate MCP server entry, so the module stays deployed but README makes **no MCP claim** (Best Agents bonus rests on the agent+action). (2) Site users have real names: committed captures crop them out (`docs/MANUAL-FIXES.md`); the CP3 video still needs fictional-named accounts. (3) Stray FIN-1 agent session and an empty draft agent deleted. (4) 390px checked in Demo Mode: 5/5 scenarios, no horizontal overflow, slider + brief present.
- [CP2 judge fixes] Removed the `probeCapabilities` resolver + "Probe Live APIs" card (it logged full ADF bodies; fixtures already captured). Conversation starters are key-agnostic. Card headers lead with plain language, paper name as subtitle; latency pill reads "kernel N ms". README: probe row dropped from Verified Metrics, one-user Holders allowed, private-clone note. Deployed v2.7.0.
- [CP2 reviewer fixes] Hydrate keeps `seed:` labels on post-issue failures; `hardBreak` splits `Cites`; clause/capability tables are found inside layouts/panels/expands; malformed historical versions are kept with no clauses; client fallback is FIN-408 by id; slider memo/deps/precision fixed. 5 new tests (`tests/smoke/hydrate.test.ts`). Clause links open the page but do not scroll (Section text is not Confluence's heading id): do not say "jump to clause" in the video.
- [CP3 to-do from judge-auditor] `forge deploy -e production` + sharing link on README line 1; demo video + DEMO-SCRIPT + Devpost copy; storyboard re-based on live FIN-1/2/3 (or Recorded Run badge on seed footage); make repo public at submission; fresh-consent test on a new user (`04-fresh-install.png`).
- [CP2 bonus 1] `rovo:mcp` `signet-mcp` reuses `verify-approval`, with `app.rovo` metadata. Lint: 0 issues. Deployed v2.5.0, no new scopes. Not listed in Rovo Studio as an MCP server (2026-12-09); kept, unclaimed.
- [CP2 bonus 2/4] Scented counterfactual slider: 96 real `verify()` bins on a log track. "Copy Escalation Brief" uses `formatEscalationBrief` in `src/summary.ts`. Clause anchors are Confluence jump links via `router.open`.
- [CP2 bonus 3] Live FIN-2 (Northstar page `4685825` v2) is BLOCKED with Honeychecker TRIPPED on `B-2.1-r3`. Live FIN-3 (Halvorsen page `4751361`, v1 → v2 typo fix) is VERIFIED with Early Cutoff. Both were created via REST in Claude's browser session.
- [CP2 evidence] `docs/assets/cp2-live-{before,after,honeychecker}.png` are panel-only crops. The Rovo answer for FIN-1 was BLOCKED, Live Atlassian, v4, with no consent prompt (step 1a Rovo half: PASS). Bonus 4 was verified in live Jira: "Copied" shows, and the `#4-2-interest-wire-ceiling` link opens the Confluence page in a new tab.
- [CP2 step 1a] Live path uses `api.asUser()`. The panel probe returned 200 with the error uncaught and showed no consent prompt for the installing user. The resolver rethrows `NeedsAuthenticationError`, so new users get "Allow access". The Rovo action falls back to a labelled Recorded Run. No disclosure needed (SPEC §5 holds).
- [CP2 step 1b] ADF mentions carry `attrs.text`, so no `read:jira-user` scope.
- [CP2 step 1c] v2 `/versions` and `?version=N` return 200 (~200ms), so no KVS cache.
- [CP2 step 1d] `spaceKey` is derived from the page `_links.webui`. The direct space endpoints threw and their error was not captured. No scope was added, so no `forge install --upgrade`.
- [CP2 step 1e] Jira issue, comments, labels, and remotelinks return 200. Fixtures are in `docs/probes/cp2-adf/` (scrubbed; see `docs/MANUAL-FIXES.md`).
- [CP2 steps 2–4, 6, 8] Claude (`claude/cp2-live-adapter`) delivered:
  - `src/adapter/{parse,hydrate}.ts`, `src/summary.ts`, zero approvals ⇒ `unverified`, and the live resolver and action;
  - tests: 24/24 smoke (incl. reviewer P1 fixes);
  - bench: `npm run bench -- --check` reproduces 5/5;
  - deploy: `v2.4.0`, with FIN-1 showing **Live Atlassian · VERIFIED**.
- [CP2] Step 7 (`frontend/`) merged (`86fe452`): iframe-safe 10s `getContext()` timeout, Refresh button, `fallbackReason` + `requestedKey`, Mélange fold, Mulberry32 Sketchy SVG strokes; verified 5/5 scenarios at `1440x900` and `390x844` with `0` console/overflow errors.
- [CP2] Root `"bench"` script + `vite-node` devDep added, Step 1 uncaught `asUser` probe deployed (`v2.3.0`), `SGP` page `4096001` (v3) and `FIN-1` provisioned (`ffba724`); Rovo `verifyApprovalAction` returned no consent prompt. Panel `Probe Live APIs` pending user/Claude browser run.
- [CP1 review] Kernel move `lib/signet-engine/` → `src/engine/` approved; SPEC §3/§4 paths updated.
- [CP1 review] SPEC §4 amended: zero approvals ⇒ `unverified` (was `stale`). SPEC §3 Tier A amended: fallback picks seed by `seed:<ID>` label → same key → `FIN-408`.
- [CP1 review] `asApp` accepted for CP1 seed-only reads. CP2 step 1 re-probes `asUser` with `NeedsAuthenticationError` left uncaught and decides; if it stays `asApp`, disclose it (SPEC §5 says "Forge user context only").
- [CP1] Switched `probeCapabilities` (and CP2 Live Adapter plan) from `api.asUser()` to `api.asApp()` after live Jira Custom UI test showed `NeedsAuthenticationError` (`"Authentication Required"`) without per-user OAuth consent; `viewportSize: large` set on `signet-panel`.
- [CP1] Excluded event `scripts/quickstart.sh` and `scripts/app` in `scripts/test-gate.sh` `setup()` (271/271 PASS locally and in `verify.yml` CI).
- Changed (CP1 review): `docs/SPEC.md`, `docs/plans/cp1-walking-skeleton.md`, `docs/plans/cp2-live-adapter.md`, `docs/HANDOFF.md`, `docs/AGENT-LOG.md`.
