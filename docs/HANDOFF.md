# Dual-Agent Handoff Log (Antigravity <-> Claude Code)

Keep this file under 60 lines (gate warns above 80 lines; never delete the required section headings). Append checkpoint usage, LLM spend, and milestone history to `docs/AGENT-LOG.md`.

## Current Milestone & Live Links
- **Checkpoint / Phase:** CP1 local build + Forge dev deploy (`v2.1.0`) done; paused at site install (`forge site provision` / `--site` needed) before `rc-1` tag.
- **Last Gate (`bash scripts/verify.sh`):** PASS (2026-12-09; 9/9 smoke tests, root + `frontend/` typecheck & Vite build, `forge lint` 0 issues) · **Tag:** none
- **Active Work Order (`docs/plans/`):** `docs/plans/cp1-walking-skeleton.md` (`active` — steps 1–3, 4 deploy/MCP probe, 5–9, local Demo Mode QA done; site install & step 10 pending)
- **Live / Demo Target:** Forge app `ari:cloud:ecosystem::app/467e7c9e-4b6f-4e10-b904-ad3d2612038e` deployed to `development` (`v2.1.0`, Runs on Atlassian eligible); local Demo Mode verified at `localhost:5173`.
- **Sponsor / Model API Ping:** `docs/probes/cp1-capability-probe.json` committed (`rovo:mcp` lint PASS; Jira/Confluence REST + Rovo chat pending demo-site install). Product LLM spend is $0.

## Active 3-Worker Swarm Locks (Prefer Antigravity `/swarm` with `workspace: "share"`)
Event override: `src/` holds Forge handlers + kernel (`src/engine/`) and belongs to **Worker 1**, not Worker 2 (SPEC §4).
- **Worker 1 (`src/`, `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`):** [Idle — CP1 steps 1–4 deploy done]
- **Worker 2 (`frontend/` only, incl. its `package.json` + lockfile):** [Idle — CP1 steps 5–6 done]
- **Worker 3 (`seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate workflows, `docs/assets/`, `README.md`):** [Idle — CP1 steps 7–9 done]

## Requests (Cross-Lock Edits — Owner Applies & Deletes Line)
- [CP1] -> **User**: Confirm `forge site provision` (or provide `--site <site>.atlassian.net`), complete Developer Space setup (`https://developer.atlassian.com/console/developer-space/f95fc45c-e11a-47c3-bd65-c01fa9d24383`), and advise when ready to push `main` to GitHub.

## Recent Decisions & Changed Files
- [CP1] **Kernel moved `lib/signet-engine/` -> `src/engine/`** per SPEC §4 because Forge's webpack bundler could not resolve `../lib/signet-engine/index.js`; `../seed/demo-data.json` bundled cleanly from `src/index.ts`. Removed `"noEmit": true` from root `tsconfig.json` (blocked `ts-loader`).
- [CP1] **Lazy `@forge/bridge` import** in `frontend/src/App.tsx`: `@forge/bridge` throws at import time outside an Atlassian iframe, so it is dynamically imported only when `window.self !== window.top`.
- [CP1] **Throwaway `rovo:mcp` lint probe PASS** (0 issues) when `description` is omitted from `rovo:mcp` and `app.rovo` metadata is provided.
- Changed: `package.json`, `package-lock.json`, `tsconfig.json`, `manifest.yml`, `src/**`, `seed/demo-data.json`, `tests/smoke/**`, `scripts/quickstart.sh`, `frontend/**`, `docs/probes/cp1-capability-probe.json`.
