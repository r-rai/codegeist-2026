# Machine-Checkable Hackathon Goals (`FROZEN — architect CP0, 2026-12-09`)

Every goal below must be backed by an executable command, a committed artifact, or a host-verified screenshot; vague process prompts don't count. Log `/usage` (5h and weekly %) in `docs/AGENT-LOG.md` at every checkpoint (`CP0`–`CP4`).

All times are IST (UTC+5:30) unless marked PT. The official deadline is **Dec 22, 2026, 12:00 PT (Dec 23, 01:30 IST)**.

## Checkpoint Schedule
- **CP0 (Dec 9):**
  - 4-stage research funnel done.
  - Rules digested verbatim.
  - Conflict table, contracts, and locks frozen in `docs/SPEC.md`.
  - CP1 work order issued.
- **CP1 (Dec 11, 21:00):** `docs/plans/cp1-walking-skeleton.md` done and tagged `rc-1`. It covers:
  - the GitHub remote, with push and green CI (`verify.yml`)
  - the kernel and seed passing smoke tests
  - local Demo Mode
  - Forge deploy + install on the dev site
  - the capability probe committed
- **CP2 (Dec 15, 21:00):**
  - Live Adapter (§4) verifying real Jira issues against real Confluence pages.
  - Rovo agent/action working in Rovo chat.
  - Mélange / VSUP / Sketchy lenses.
  - 5 seed scenarios + bench regenerator.
  - `judge-auditor` pass, `/usage` weekly check, scope trim.
  - Go/no-go on `rovo:mcp`.
  - Tagged `rc-2`.
- **CP3 (Dec 19, 21:00 — Freeze):**
  - `freeze` tag.
  - `forge deploy -e production` and the sharing link installed on a separate free Atlassian Cloud developer site. It must be a different site because only one provisioned site is allowed.
  - `/tmp/fresh-check` dry run of `bash scripts/quickstart.sh`.
  - `docs/DEMO-SCRIPT.md` written and the Take-1 YouTube video recorded.
- **CP4 (Dec 21, 12:00 PT = Dec 22, 01:30 IST — submit ≥24h early, inside the first-300 swag window):**
  - Final `judge-auditor` pass.
  - `cleanup-for-submit.sh --apply`.
  - `VERIFY_SUBMIT=1 bash scripts/verify.sh` passes.
  - Devpost submitted with Category **Apps for Business Teams** + Bonus **Best Agents** (+ MCP if it shipped).

## Tier 1 — Code, Compliance & Evidence-Integrity Gate (0 Tokens)
- [x] `bash scripts/verify.sh` exits `0`. That covers zero secrets, zero placeholders, intact HANDOFF sections, and clean root + `frontend/` typecheck, build, and smoke.
- [x] **By CP1:**
  - `git remote -v` is non-empty.
  - `gh run list --workflow verify.yml --limit 1` shows `success` for both the `verify` and `quickstart` jobs.
- [x] **By CP3:** `git clone <remote> /tmp/fresh-check && cd /tmp/fresh-check && bash scripts/quickstart.sh` exits `0`.
- [x] **Evidence integrity:**
  - Every number in `README.md`, Devpost copy, or video maps to a committed artifact plus a `--check` regenerator. This includes "expected verdicts reproduced N/N" from `npm run bench -- --check`, and `latencyMs` p50/p95 from the same bench.
  - Fallbacks are labeled `"Recorded Run"`.
  - No "accuracy" claims on self-authored fixtures.
- [x] **At CP4:** `VERIFY_SUBMIT=1 bash scripts/verify.sh` exits `0`.

## Tier 2 — Contract, Platform Ping & Backend Gate (Worker 1)
- [x] **By CP1:**
  - `forge lint` exits `0`.
  - `forge deploy -e development` exits `0`.
  - `forge install list` shows the `forge site provision` site (Jira + Confluence).
  - `docs/probes/cp1-capability-probe.json` is committed, recording Jira REST, Confluence REST, Rovo chat availability, and `rovo:mcp` lint acceptance.
  - Any missing capability is recorded as a pivot in `docs/HANDOFF.md`.
- [x] **By CP1:** `npm run typecheck` and `npm run test:smoke` exit `0`, and every seed scenario's `verify()` verdict equals `expectedVerdict`.
- [x] **Tier A:**
  - Resolvers and the `verify-approval` action finish within the `10s` REST budget.
  - The action response is `<100 KB`. Asserted in `tests/smoke`.
  - A missing link, timeout, or REST error yields `fallbackUsed: true` and `source: "recorded-run"` without throwing.
- [x] **By CP2:** editing a clause value on the live Confluence policy page changes the panel verdict after a refresh. Proven by a before/after screenshot pair in `docs/assets/`.

## Tier 3 — Deliverable & Demo Gate (Workers 2 & 3)
- [x] **By CP1:**
  - The issue panel renders a `VerificationReport` inside Jira on the dev site (`docs/assets/cp1-issue-panel.png`).
  - Local Demo Mode (`npm --prefix frontend run dev`) renders on `localhost:5173` with `0` console errors.
- [ ] **By CP3:** the production sharing link installs on a separate free cloud developer site and the panel renders. Screenshot: `docs/assets/04-fresh-install.png`.
- [x] The panel renders at `1440x900` and `390x844` in `<3s`, with `0` horizontal overflow, `0` console errors, and `0` failed `4xx/5xx` requests.
- [x] The happy path (`FIN-408` → `SUP-219` → `HR-088`) shows `<300ms` first stage-pill feedback and visible "Before → After" proof (green approvals → verdict + witness).
- [ ] Screenshots `docs/assets/01-hero.png`, `02-workflow.png`, and `03-result.png` are committed. *(Note: current `README.md` uses `redesign-desktop-1440x900.png`, `cp3-confluence-byline.png`, `cp2-rovo-live.png`, `cp3-guided-tour.png`, `guide-retired-rule-sup219.png`, and `guide-typo-safe-hr088.png`; production fictional-name `01/02/03` captures remain open for user.)*
- [x] `README.md` contains step-by-step judge install and configuration instructions (sharing link, sample policy page, sample issues), as Rules §4 requires.

## Bounded `/goal` Recipes
- **Antigravity (`/goal`):** use for multi-step build + verification slices (`bash scripts/verify.sh` + deliverable QA).
- **Claude Code (`/goal`):** use sparingly on Claude Pro and never with `/loop`.
  ```text
  /goal VERIFY_FAST=1 bash scripts/verify.sh and npm run test:smoke both exit 0 with 0 failures.
  ```
