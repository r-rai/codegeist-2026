# Dual-Agent Handoff Log (Antigravity <-> Claude Code)

Keep this file under 60 lines (gate warns above 80 lines; never delete the required section headings). Append checkpoint usage, LLM spend, and milestone history to `docs/AGENT-LOG.md`.

## Current Milestone & Live Links
- **Checkpoint / Phase:** CP1 approved (Claude `reviewer`: APPROVE WITH P1s on `rc-1`). CP2 is open, due Dec 15 21:00 IST.
- **Last Gate (`bash scripts/verify.sh`):** PASS, re-run by the reviewer on `rc-1` (2026-12-09): 9/9 smoke, `test-gate.sh` 271/271, quickstart exit 0. CI `verify.yml` run `48307860594` on `rc-1` is green. · **Tag:** `rc-1`
- **Active Work Order (`docs/plans/`):** `docs/plans/cp2-live-adapter.md` (`active`). `cp1-walking-skeleton.md` is `done`.
- **Live / Demo Target:** `https://one-atlas-ecqa.atlassian.net` (`PLAT-33259`, `FIN-1`, Confluence `SGP` page `4096001` v3, `development` v2.3.0, Runs on Atlassian eligible) · **GitHub:** `https://github.com/r-rai/codegeist-2026` (private) · **Local Demo:** `localhost:5173`
- **Sponsor / Model API Ping:** `docs/probes/cp1-capability-probe.json` complete (`api.asApp()` `jiraIssue` 200 / `373.3ms`, `confluencePages` 200 / `318.3ms`, `SignetGate Auditor` Rovo Chat + `verify-approval` PASS). Product LLM spend is $0.

## Active 3-Worker Swarm Locks (Prefer Antigravity `/swarm` with `workspace: "share"`)
Event override: `src/` holds Forge handlers + kernel (`src/engine/`) and belongs to **Worker 1**, not Worker 2 (SPEC §4).
- **Worker 1 (`src/`, `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`):** [CP2 steps 1–5: live probe **first**, then adapter, live resolvers/action, zero-approval ruling, `rovo:mcp` go/no-go]
- **Worker 2 (`frontend/` only, incl. its `package.json` + lockfile):** [CP2 step 7: iframe-safe Forge detection, `fallbackReason`, Mélange / VSUP / Sketchy]
- **Worker 3 (`seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate workflows, `docs/assets/`, `README.md`):** [CP2 steps 6, 8, 9: adapter tests on probe fixtures, bench `--check`, README judge setup + live before/after screenshots]

## Requests (Cross-Lock Edits — Owner Applies & Deletes Line)
None.

## Recent Decisions & Changed Files
- [CP2 step 1a] Live path uses `api.asUser()`. The panel probe returned 200 with the error uncaught and showed no consent prompt for the installing user. The resolver rethrows `NeedsAuthenticationError`, so new users get "Allow access". The Rovo action falls back to a labelled Recorded Run. No disclosure needed (SPEC §5 holds).
- [CP2 step 1b] ADF mentions carry `attrs.text`, so no `read:jira-user` scope.
- [CP2 step 1c] v2 `/versions` and `?version=N` return 200 (~200ms), so no KVS cache.
- [CP2 step 1d] `spaceKey` is derived from the page `_links.webui`. The direct space endpoints threw and their error was not captured. No scope was added, so no `forge install --upgrade`.
- [CP2 step 1e] Jira issue, comments, labels, and remotelinks return 200. Fixtures are in `docs/probes/cp2-adf/` (scrubbed; see `docs/MANUAL-FIXES.md`).
- [CP2 steps 2–4, 6, 8] Claude (`claude/cp2-live-adapter`) delivered:
  - `src/adapter/{parse,hydrate}.ts`, `src/summary.ts`, zero approvals ⇒ `unverified`, and the live resolver and action;
  - tests: 18/18 smoke;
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
