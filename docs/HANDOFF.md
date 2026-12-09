# Dual-Agent Handoff Log (Antigravity <-> Claude Code)

Keep this file under 60 lines (gate warns above 80 lines; never delete the required section headings). Append checkpoint usage, LLM spend, and milestone history to `docs/AGENT-LOG.md`.

## Current Milestone & Live Links
- **Checkpoint / Phase:** CP0 done: `docs/SPEC.md` + `docs/GOALS.md` **FROZEN** (2026-12-09). Next is CP1 (due Dec 11, 21:00 IST, tag `rc-1`).
- **Last Gate (`bash scripts/verify.sh`):** PASS on the CP0 working tree (2026-12-09; `test-gate.sh` 271/271). **Tag:** none
- **Active Work Order (`docs/plans/`):** `docs/plans/cp1-walking-skeleton.md` (`active`)
- **Live / Demo Target:** Forge installation (sharing) link on the dev site; production link + fresh-site install at CP3. Local Demo Mode (`localhost:5173`) is for dev and video fallback only.
- **Sponsor / Model API Ping:** Forge deploy + install + `docs/probes/cp1-capability-probe.json` (Jira, Confluence, Rovo chat, `rovo:mcp` lint) are due at CP1. Product LLM spend is $0.

## Active 3-Worker Swarm Locks (Prefer Antigravity `/swarm` with `workspace: "share"`)
Event override: `src/` holds Forge handlers and belongs to **Worker 1**, not Worker 2 (SPEC §4).
- **Worker 1 (`src/`, `lib/`, root `package.json` + lockfile, `tsconfig.json`, `manifest.yml`, `.env.example`, `docs/probes/`):** [CP1 Swarm A, steps 1–4: kernel, Forge app, deploy ping + probe]
- **Worker 2 (`frontend/` only, incl. its `package.json` + lockfile):** [CP1 Swarm B, steps 5–6: Vite panel + local Demo Mode]
- **Worker 3 (`seed/`, `tests/`, `scripts/app/`, `scripts/quickstart.sh`, non-gate workflows, `docs/assets/`, `README.md`):** [CP1 Swarm C, steps 7–9: 5 seed scenarios, smoke tests, quickstart]

## Requests (Cross-Lock Edits — Owner Applies & Deletes Line)
- [architect] -> **User**: Step 0 of the CP1 order: create the GitHub remote (private OK), run `forge login`, then `forge site provision` (Rovo Enterprise included). Blocks the Swarm A step 4 deploy ping and CI.

## Recent Decisions & Changed Files
- [CP0 architect] **Rules read verbatim** from `/rules`, plus the Overview and Resources pages, through the browser. Provisioned dev site: one per account, 90 days, includes Rovo Enterprise. Fresh-install test at CP3 uses a separate free cloud developer site.
- [CP0 architect] **Bonus scope cut**: the rules allow "up to one Grand Prize and one Bonus Prize". Committed to **Best Agents** only, with `rovo:mcp` as a stretch decided at CP2. **Teamwork Graph, Marketplace, and `@forge/llm` are cut.**
- [CP0 architect] **Live verification required**: Tech Impl penalizes "a single hardcoded demo path". At CP2 the Forge app must verify real Jira issues against real Confluence pages (SPEC §4 Live Adapter). The seed is fallback + benchmark ground truth only.
- [CP0 architect] **Deliverable reframed**: the judged surface is the Forge install link. No hosted standalone site. Video/UI/seed use only fictional orgs (video must not include third-party trademarks).
- [CP0 architect] Contracts frozen in SPEC §4 (`contracts.ts` verbatim block, verdict precedence, `fallbackUsed`/`source`). `seed/demo-data.json` stub written (FIN-408 blocked, SUP-219 blocked, HR-088 verified). Atlassian `ATATT3` token pattern added to the secret scan.
- Changed: `docs/SPEC.md`, `docs/GOALS.md`, `docs/HANDOFF.md`, `docs/AGENT-LOG.md`, `docs/plans/cp1-walking-skeleton.md`, `seed/demo-data.json`, `CLAUDE.md`, `GEMINI.md`, `.agents/skills/frontend-engineer/SKILL.md`, `.env.example`, `scripts/secret-patterns.txt`, `scripts/secret-prefixes.txt`.
