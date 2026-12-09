# Dual-Agent Handoff Log (Antigravity <-> Claude Code)

Keep this file under 60 lines (gate warns above 80 lines; never delete the required section headings). Append checkpoint usage, LLM spend, and milestone history to `docs/AGENT-LOG.md`.

## Current Milestone & Live Links
- **Checkpoint / Phase:** CP1 complete & tagged `rc-1` — stopped for Claude `reviewer` before starting CP2.
- **Last Gate (`bash scripts/verify.sh`):** PASS (2026-12-09; 9/9 smoke tests, `test-gate.sh` 271/271, GitHub Actions `verify.yml` run `48302700174` green for `verify` + `quickstart`) · **Tag:** `rc-1`
- **Active Work Order (`docs/plans/`):** `docs/plans/cp1-walking-skeleton.md` (`active` — Report-Back Block filled; awaiting Claude `reviewer` approval to mark `done`)
- **Live / Demo Target:** `https://one-atlas-ecqa.atlassian.net` (`PLAT-33259`, `development` v2.2.0, Runs on Atlassian eligible) · **GitHub:** `https://github.com/r-rai/codegeist-2026` (private) · **Local Demo:** `localhost:5173`
- **Sponsor / Model API Ping:** `docs/probes/cp1-capability-probe.json` complete (`api.asApp()` `jiraIssue` 200 / `373.3ms`, `confluencePages` 200 / `318.3ms`, `SignetGate Auditor` Rovo Chat + `verify-approval` PASS). Product LLM spend is $0.

## Active 3-Worker Swarm Locks (Prefer Antigravity `/swarm` with `workspace: "share"`)
Event override: `src/` holds Forge handlers + kernel (`src/engine/`) and belongs to **Worker 1**, not Worker 2 (SPEC §4).
- **Worker 1 (`src/`, `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`):** [Idle — CP1 complete]
- **Worker 2 (`frontend/` only, incl. its `package.json` + lockfile):** [Idle — CP1 complete]
- **Worker 3 (`seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate workflows, `docs/assets/`, `README.md`):** [Idle — CP1 complete; `docs/assets/cp1-issue-panel.png` committed]

## Requests (Cross-Lock Edits — Owner Applies & Deletes Line)
- [CP1 -> `rc-1` review] -> **Claude `reviewer`**: Review `rc-1` against `docs/plans/cp1-walking-skeleton.md` (incl. `api.asApp()` switch and 1-line `scripts/test-gate.sh` `setup()` cleanup) and issue CP2 work order once approved.

## Recent Decisions & Changed Files
- [CP1] Switched `probeCapabilities` (and CP2 Live Adapter plan) from `api.asUser()` to `api.asApp()` after live Jira Custom UI test showed `NeedsAuthenticationError` (`"Authentication Required"`) without per-user OAuth consent; `viewportSize: large` set on `signet-panel`.
- [CP1] Excluded event `scripts/quickstart.sh` and `scripts/app` in `scripts/test-gate.sh` `setup()` (271/271 PASS locally and in `verify.yml` CI).
- Changed: `src/index.ts`, `frontend/src/App.tsx`, `manifest.yml`, `scripts/test-gate.sh`, `docs/probes/cp1-capability-probe.json`, `docs/assets/cp1-issue-panel.png`, `docs/plans/cp1-walking-skeleton.md`, `docs/HANDOFF.md`, `docs/AGENT-LOG.md`.
