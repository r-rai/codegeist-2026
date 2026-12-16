# Agent Usage, Spend & Milestone Log

Append-only history for checkpoint `/usage` quota snapshots, product LLM spend, and milestone reviews. Keep `docs/HANDOFF.md` as the compact rolling baton (<60 lines) and record durable logs here.

## Checkpoint Quota Log (`/usage` — 5h & Weekly)

Log Claude Pro `/usage` (5h session % and weekly %) and Antigravity quota notes at every checkpoint (`CP0`–`CP4`) so high-intensity sprints have early cap warnings.

| Checkpoint | Timestamp | Claude 5h % | Claude Weekly % | Model / Mode | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| CP0 | 2026-12-09 13:40 IST | 18% | 55% (resets Dec 10 06:30 IST) | `opus` (architect) | SPEC/GOALS freeze + CP1 order. Weekly is past half on Day 1: keep Claude to reviews; Antigravity executes CP1. |
| CP1 | 2026-12-09 18:40 IST | 4% | 57% (resets Dec 10 06:30 IST) | `opus` (reviewer) | rc-1 review + CP2 work order. Weekly barely moved since CP0; still keep Claude to review/judge passes. |

## Product LLM Spend Ledger

Track all product/pipeline LLM calls against the cap approved in `docs/SPEC.md` §3 and active `docs/plans/*.md` work orders.

| Timestamp | Provider / Model | Work Order / Stage | Requests / Tokens | Est. Cost (USD) | Cap Remaining |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-09 | None | CP0 freeze | 0 | $0.00 | $0.00 cap (SPEC §3: no product LLM) |

## Milestone & Review History

- **[CP0]:** Repository initialized from `hackathon-agent-kit`.
- **[CP0 - 2026-12-09]:** Cleanly bootstrapped `/home/ravi/hackathons/codegeist-2026` (`--format multiday --deliverable web-live-url`; `test-gate.sh` 269/269 PASS). Completed 3-scout live research recon (HCI/Perceptual, Systems/Verification, Codegeist History & Forge Limits). Locked Merge B (**SignetGate** — Business Teams primary track + Best Agents, Best Atlassian MCP, Best Teamwork Graph bonus tracks). Sequence: local Demo Mode + Forge scaffold first, then wire Forge deploy once Atlassian Cloud Developer site is ready.
- **[CP0 architect - 2026-12-09]:** Read Official Rules verbatim. Froze `docs/SPEC.md` + `docs/GOALS.md`. Cut bonus stacking to Best Agents (rule: max one Bonus Prize per submission; MCP stretch; TWG/Marketplace/`@forge/llm` cut). Required live Jira+Confluence verification (Tech Impl "single hardcoded demo path" clause). Reassigned `src/` to Worker 1 for Forge handlers. Wrote the `seed/demo-data.json` stub (3 scenarios) and issued `docs/plans/cp1-walking-skeleton.md`.
- **[CP1 progress - 2026-12-09]:** Implemented deterministic kernel (moved `lib/signet-engine/` -> `src/engine/` per SPEC §4 for Forge bundler compatibility), Forge `manifest.yml` + `src/index.ts` handlers, 5-scenario `seed/demo-data.json`, 9/9 offline smoke tests (`tests/smoke/`), `scripts/quickstart.sh`, and React/Vite Custom UI + local Demo Mode (`frontend/`). Registered Developer Space `signetgate-space` + Forge app `signetgate`, deployed `v2.1.0` to `development` (Runs on Atlassian eligible), verified `rovo:mcp` lint on scratch manifest, and verified local Demo Mode in headless browser (`0` console/network errors, `0` overflow at `1440x900` and `390x844`). Paused before `forge install` because no provisioned demo site exists yet; product LLM spend remains `$0.00`.
- **[CP1 site install - 2026-12-09]:** Provisioned 90-day Forge demo site `https://one-atlas-ecqa.atlassian.net` and installed `signetgate` (`development` v2) onto both Jira (`c108ed2b-851f-4439-83c5-91e029315408`) and Confluence (`ee50109a-4982-4c69-8008-13aa52c4f7b8`). Live Jira panel REST probe, Rovo chat verification, `docs/assets/cp1-issue-panel.png`, GitHub push/CI, and `rc-1` tag queued for next session.
- **[CP1 complete - 2026-12-09]:** Completed live Jira panel verification on `https://one-atlas-ecqa.atlassian.net` (`PLAT-33259`), Rovo Chat verification (`SignetGate Auditor` invoked `verify-approval` for `FIN-408`), switched REST probe to `api.asApp()` (`v2.2.0` deployed; `jiraIssue` 200 / `373.3ms`, `confluencePages` 200 / `318.3ms`), captured `docs/assets/cp1-issue-panel.png`, fixed `scripts/test-gate.sh` `setup()` (`271/271` PASS), pushed private repo `https://github.com/r-rai/codegeist-2026` with green `verify.yml` (`48302700174`: `verify` + `quickstart` success), filled `docs/plans/cp1-walking-skeleton.md` Report-Back Block, and tagged `rc-1` for Claude `reviewer`. Product LLM spend remains `$0.00`.
- **[CP1 reviewer - 2026-12-09]:** `rc-1` (`7e8bba5`) **APPROVE WITH P1s**. Re-ran quickstart/verify/test-gate (9/9, PASS, 271/271); CI is green on `rc-1` (`48307860594`). Contract is byte-identical to SPEC §4. Rulings: `src/engine/` move OK; zero approvals ⇒ `unverified`; seed fallback by `seed:<ID>` label; `asApp` provisional pending the CP2 `asUser` re-probe. 7 P1s carried into `docs/plans/cp2-live-adapter.md`.
- **[CP2 Claude - 2026-12-09]:** Work on `claude/cp2-live-adapter`, starting from `main` `ab49f9f`:
  - Live `asUser` adapter (`src/adapter/`), a shared resolver/action path, the zero-approval ruling, and `src/summary.ts`.
  - 19/19 smoke tests and bench `--check` 5/5.
  - Bonus 1–4: `rovo:mcp`, Scented slider, live FIN-2/FIN-3, escalation brief.
  - Deployed `development` v2.4.0 → v2.6.0.
  - Live FIN-1 VERIFIED, then BLOCKED after the T-4.2 edit (v4). FIN-2 BLOCKED with Honeychecker. FIN-3 VERIFIED with Early Cutoff. Rovo answered Live Atlassian.
  - Product LLM spend $0.00.
  - `/usage`: 5h 31%, weekly 61%.
  - `reviewer` and `judge-auditor` not run yet.
- **[CP2 judge-auditor - 2026-12-09]:** First audit, no baseline. TechImpl 8 / Design 6 / Impact 6 / Innovation 8 / Presentation 3 (provisional) = 31/50; Stage One PASS. 8 P0s: sharing link, video + Devpost, real names on site, storyboard vs live, private-repo clone, README probe metric, `rovo:mcp` unconfirmed, CI on branch. Fixed in-session: README metric + clone note, `rovo:mcp` claim withdrawn (not listed in Studio), CI green (`48368483444`), probe UI/logging removed, plain-language headers, key-agnostic starters (v2.7.0). The rest are CP3 items in `docs/HANDOFF.md`.
- **[CP2 reviewer - 2026-12-09]:** `claude/cp2-live-adapter` @`440a7fb` vs `main`: APPROVE WITH P1s (0 P0, 7 P1: seed label lost on post-issue fallback, prod probe resolver/logging, hardBreak in Cites, nested tables, consent prompt unobserved, rovo:mcp unverified, CI not run). Re-ran typecheck x2, smoke 19/19, bench --check 5/5, VERIFY_FAST PASS, fresh-clone quickstart exit 0. Claude fixed all code P1s + most P2s in-session (smoke 24/24); consent prompt for a first-time user remains unobserved (CP3 fresh-site test).
- **[CP2 close-out /usage - 2026-12-10 00:15 IST]:** after reviewer + judge-auditor (Opus) and fixes: 5h 20%, weekly 64% (Pro). `development` v2.9.0 deployed (actionable consent fallback text); product LLM spend $0.00.
- **[CP3 mid-checkpoint judge-auditor (Antigravity) - 2026-12-10]:** TechImpl 8.5 / Design 7.0 / Impact 7.0 / Innovation 9.0 / Presentation 3.5 = 35.0/50 (+4.0 vs CP2); Stage One CONDITIONAL PASS (pending production sharing link). Claude fixed the code/doc items on `claude/cp3-freeze` (see HANDOFF). Still open: production deploy + link, fictional accounts, re-shot captures, video/DEMO-SCRIPT, public repo.
- **[CP4 pre-submit judge-auditor (Antigravity `v2.2`) - 2026-12-15]:** TechImpl 8.5 / Design 8.0 / Impact 7.5 / Innovation 9.0 / Presentation 5.5 = 38.5/50 (+3.5 vs CP3 mid); Stage One CONDITIONAL PASS; v2.2 UI/pitch craft PASS; deployed `development` `v2.13.0` + `production` `v2.1.0` (`Runs on Atlassian` eligible); open P0s: production sharing link + fresh-site `04-fresh-install.png`, fictional-account `01-hero/02-workflow/03-result.png`, public YouTube video (`DEMO-SCRIPT.md`), and Devpost URLs.
- **[CP4 unslop & readiness review (Antigravity) - 2026-12-16]:** Removed merged dangling worktree, applied `unslop` polish pass across `frontend/src/` and de-slopped `docs/{DEVPOST-SUBMISSION,PITCH-DECK-OUTLINE,DEMO-SCRIPT}.md` + `README.md`, verified `1440x900`/`390x844`/`360x844` (`0` console/network/overflow errors) + re-captured `redesign-*` assets, re-deployed `development` `v2.14.0` + `production` `v2.2.0`; remaining P0s are user-owned (Developer Console sharing link, fictional-name live captures, fresh-site install, public YouTube video, `cleanup-for-submit.sh --apply`, `freeze` tag).
