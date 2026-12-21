# SignetGate

**When Treasury lowers a wire cap in Confluence, every Jira approval that relied on the old cap goes red that minute. If someone only fixes a typo, nothing changes.**

SignetGate is for finance controllers, support leads, and HR ops teams who release money or data on a Jira `Approved` comment. It checks each approval against the governing Confluence policy and that policy's full revision history, deterministically, inside Atlassian Forge. There is no external egress ([Runs on Atlassian eligible](docs/probes/cp3-runs-on-atlassian.txt)) and the product spends $0 on LLMs.

**Install:** use the Forge installation link on the Devpost page (Jira + Confluence) · **Video:** linked on the Devpost page · **Offline Demo Mode:** `npm --prefix frontend run dev`, then open `http://localhost:5173` (5 seeded scenarios, badged **Recorded Run**).

**Docs:** [User Guide](docs/USER-GUIDE.md) · [Implementation & Testing Guide](docs/IMPLEMENTATION-GUIDE.md) · [Agent Setup Guide](docs/AGENT-SETUP.md) · [AGENTS.md](AGENTS.md) · [Privacy Policy](PRIVACY.md) · [Demo Script](docs/DEMO-SCRIPT.md) · [Devpost Copy](docs/DEVPOST-SUBMISSION.md)

## Judge Quickstart (no admin setup, works on a fresh site)
The app asks for read/write access to Jira and Confluence plus Forge storage. It makes no external network calls.

1. **Allow access once:** open any Jira issue, then **••• / Apps → SignetGate**, and accept **Allow access** if prompted. The issue's Details sidebar shows a **Policy Gate: Setup** lozenge.
2. **Create a live policy in one click:** on the unlinked issue, choose a Business-Team preset (**Finance: Wire Cap**, **Support: Retired Rule `v1→v2`**, or **HR: Typo-Safe Edit**) and click **Create & link live policy** (or search and link an existing Confluence page). SignetGate creates the Confluence SOP page in an accessible **shared (non-personal)** Confluence space, links it to the issue, appends sample fields if absent, and runs live verification.
3. **Watch an approval go stale (two-way Jira ↔ Confluence loop with strict Maker-Checker):**
   - From a **second Jira account** (not the ticket reporter — strict Maker-Checker rejects self-approvals, leaving the ticket **Unverified** with a Maker-Checker alert), comment `Approved`, then click **Refresh**. On the Finance preset, the result is **Blocked**: `$12,000,000` against a `$7,800,000` ceiling, with **Treasury Principal Committee** named as the escalation (Support `v1→v2` trips the retired-rule check on `B-2.1-r3`).
   - Click **Open policy ↗** (or any clause link). In Confluence, **SignetGate Policy** in the page byline lists the Jira issues this page governs (open-first, with `Showing X of Y linked` counts) and 1-click links back to Jira.
   - Raise `T-4.2` to `$15,000,000` and publish, then refresh Jira. The result is now **Stale**: the numbers pass, but the sign-off predates the rule change.
   - Comment `Approved` again from the independent approver account. The result is **Verified**.
   - Fix a typo in the page's prose and publish. The result stays **Verified**, because the rules didn't change (editing `Capability | Holders`, `Release target`, or Jira payload fields invalidates the sign-off).
   - Click **Tour** in the panel header for the opt-in interactive **4-step Guided Tour**.
   - **What-if:** on `FIN-1` the `$7,800,000` what-if is **Blocked** while no independent override holder exists and flips to **Verified** once the policy lists a second approver who has approved. If a required override has no holder on the policy, the panel says **"no override approver set on the policy"** (see the [User Guide](docs/USER-GUIDE.md#6-no-override-approver-set-on-the-policy)).
4. **Ask Rovo** *(requires a Rovo-enabled site such as a provisioned Codegeist site; the Jira panel, lozenge, workflow validator, and Confluence byline work on any Jira + Confluence Cloud site)*: open **Ask Rovo → SignetGate Auditor** and try:
   - *"Can this issue be released?"*, run from the issue you just linked
   - *"What is the max safe value on this issue without an override?"*
   - *"Audit the open issues in this project for policy violations"*
   - *"Post a SignetGate audit stamp on this issue"*. Rovo shows its native **Confirm** dialog before anything is written to Jira.
5. **Optional workflow gate & dual-control quorum:** in **Project settings → Workflows**, add **SignetGate Policy Gate Validator** (`jira:workflowValidator`) to any release transition to block transitions unless live verification returns **Verified**. Add `Governance | dual-control` to a policy's `Release target` table to require 2 distinct approvers (`accountId`). Full configuration details are in [docs/IMPLEMENTATION-GUIDE.md](docs/IMPLEMENTATION-GUIDE.md).

| Jira issue panel (`1440×900`, Recorded Run `FIN-408`) | Confluence policy byline (`Live Atlassian`, `FIN-1` blast radius) | Rovo `SignetGate Auditor` (`Live Atlassian`, `FIN-1`) |
| :---: | :---: | :---: |
| ![SignetGate 1440px workspace](docs/assets/redesign-desktop-1440x900.png) | ![Confluence SignetGate Policy byline](docs/assets/cp3-confluence-byline.png) | ![Rovo SignetGate Auditor live check](docs/assets/cp2-rovo-live.png) |

| Opt-in 4-step Guided Tour (`FIN-408`) | Retired-rule trap (`SUP-219`, `B-2.1-r3`) | Typo-safe early cutoff & SHA-256 (`HR-088`) |
| :---: | :---: | :---: |
| ![SignetGate first-time Guided Tour](docs/assets/cp3-guided-tour.png) | ![SignetGate SUP-219 retired rule Honeychecker](docs/assets/guide-retired-rule-sup219.png) | ![SignetGate HR-088 typo-safe early cutoff](docs/assets/guide-typo-safe-hr088.png) |

See [docs/IMPLEMENTATION-GUIDE.md](docs/IMPLEMENTATION-GUIDE.md#6-visual-application--agent-testing-walkthrough) for the complete screenshot walkthrough (including the `360×844` sidebar, `MKT-114` Stale drift, and live Before→After `FIN-1` policy edit).

**Where it shows up:**
- **Jira Details lozenge (`jira:issueContext`):** a `Verified` / `Blocked` / `Stale` / `Unverified` badge that is always visible.
- **Jira workflow validator (`jira:workflowValidator`):** optional transition gate that blocks moving a Jira issue unless SignetGate verifies live Confluence policy compliance, Maker-Checker approval, and unchanged payload integrity.
- **Jira issue panel (`jira:issuePanel`):** opt-in 4-step **Guided Tour**, policy rule beside the ticket value, What-if simulator, copyable escalation brief, tamper-evident **Post audit receipt**, and payload + policy SHA-256 proofs.
- **Confluence policy byline (`confluence:contentBylineItem`):** the Jira issues this page governs, a shadowed-rule linter, and a rule-change vs. typo diff.
- **Rovo agent + reusable skill (`SignetGate Auditor` / `signet-policy-audit`):** 4 deterministic actions (`verify-approval`, `simulate-what-if`, `audit-policy-impact`, and `post-audit-stamp` with Rovo Confirm) that any Rovo agent can invoke as tools without hallucinating policy math.

## The Problem
Approvals in Jira are static comments. When Finance tightens a wire cap in Confluence, Support retires a legacy refund rule, or HR fixes a typo in a PTO policy, old Jira `Approved` comments sit untouched. Teams either ship out-of-policy releases or drown in false alarms whenever prose changes.

## What SignetGate Does
1. **Hydrates Jira + Confluence live under `api.asUser()`:** Reads native Jira custom fields (`customfield_*`), changelog edit history (`TOCTOU` tampering detection), clause-referenced metadata, `Field | Value` tables or `key: value` lines, `Cites:` tokens, secrecy labels, each person's latest `Approved` / `Revoked` comment ordered by `max(created, updated)` (ignoring quoted blockquotes and negated approvals), and the linked Confluence policy's version history within a single `10s` deadline. Fails closed on personal Confluence spaces (`~*`), multiple linked policy tables, non-USD `*_usd` currencies, and comma-decimal ambiguities (`7,5`).
2. **Verifies deterministically with zero LLM guesswork:** Computes semantic SHA-256 digests over active clauses + `Capability | Holders` + `Release target` + governance rules alongside a canonical **Payload SHA-256** digest. Enforces **strict Maker-Checker** (`reporter !== approver`), optional **dual-control quorum** (`Governance | dual-control`), current-digest override binding (stale overrides stay **Blocked**), and retired/unknown `Cites:` traps.
3. **Closes the governance loop across both products:** Surfaces live **Blocked** / **Verified** badges in Jira Details, blocks transitions via **`jira:workflowValidator`**, shows open-first Jira blast radius directly inside Confluence's page byline, verifies **Audit Stamp** comments against an app-private Forge KVS receipt (not editable by Jira users) for tamper detection, and offers an opt-in 4-step **Guided Tour**.
4. **Fails honestly:** If a ticket has no linked policy, lacks permission, or times out after `10s`, SignetGate never fakes a live result—it labels the fallback **Recorded Run** with the exact reason.

## How It Works
```mermaid
flowchart LR
  JIRA["Jira issue + custom fields + comments"] --> H["src/adapter/hydrate.ts<br/>asUser, 10s deadline"]
  CONF["Confluence policy + versions"] --> H
  H --> P["src/adapter/parse.ts<br/>ADF & spoofing guards"]
  P --> K["src/engine/index.ts<br/>Deterministic verify()"]
  K --> PANEL["Jira Lozenge + Panel<br/>(frontend/)"]
  K --> BYLINE["Confluence Policy Byline<br/>Blast radius + linter"]
  K --> ROVO["Rovo Auditor + Skill<br/>4 deterministic actions"]
  H -. unlinked / timeout .-> SEED[("seed/demo-data.json<br/>Recorded Run + reason")]
  SEED --> K
```

## Verified Metrics
| Metric | Value | Artifact Path | Regenerator Command |
| :--- | :--- | :--- | :--- |
| Seed verdicts reproduced (200 runs each) | 5/5 | `docs/assets/bench.json` | `npm run bench -- --check` |
| Kernel latency p50 / p95 (Node, seed scenarios; excludes Atlassian REST fetch) | 0.125 ms / 0.215 ms (recorded 2026-12-09) | `docs/assets/bench.json` | `npm run bench -- --check` |
| Offline smoke & contract tests (engine, adapter, hydrate, handlers, governance #1–#10, deadline, audit, presentation, fallback, recovery, a11y, clipboard, seed) | 168/168 across 15 test files | `docs/assets/smoke-report.json` | `npm run test:report` |

<details>
<summary>Full 3-scenario manual reproduction kit (Finance, Support, HR)</summary>

In a **Capability | Holders** table, only an **@mention** grants the capability. List a **second approver** on the Treasury and PTO pages: strict Maker-Checker removes the reporter from the eligible holders, so a single holder who is also the reporter leaves the override with nobody (the panel then flags "no override approver set on the policy"). Plain text, such as `Treasury Principal Committee`, names who to escalate to without granting override authority—and strict Maker-Checker rejects any `Approved` comment from the ticket reporter. Each author's latest `Approved` / `Revoked` comment is their single decision.

### Policy page 1 — "Meridian Treasury — Wire Release SOP"
| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T-4.1 | payment_type | == | interest | — | 4-1-payment-classification |
| T-4.2 | amount_usd | <= | $15,000,000 | treasury-principal-override | 4-2-interest-wire-ceiling |
| T-4.3 | amount_usd | <= | USD 25,000,000 | treasury-principal-override | 4-3-dual-control |

| Capability | Holders |
| :--- | :--- |
| D+:treasury-interest-release | @approver, @second-approver |
| D+:treasury-principal-override | Treasury Principal Committee |

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:treasury-confidential |
| Integrity | int:treasury-interest-release |

### Policy page 2 — "Northstar Air Customer Care — Bereavement Fare Policy"
**Publish v1** with:
| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| B-2.1-r3 | refund_window_days | <= | 90 | — | 2-1-refund-window |
| B-2.3 | refund_amount_usd | <= | $2,500 | — | 2-3-refund-cap |

**Then edit to v2** with:
| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| B-2.1 | refund_window_days | <= | 30 | care-policy-exception | 2-1-refund-window |
| B-2.2 | retroactive | == | no | care-policy-exception | 2-2-retroactive-claims |
| B-2.3 | refund_amount_usd | <= | $2,500 | — | 2-3-refund-cap |

Both versions include:
| Capability | Holders |
| :--- | :--- |
| D+:care-refund-standard | @approver |
| D+:care-policy-exception | Care Policy Council |

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:customer-pii |
| Integrity | int:care-refund-standard |

### Policy page 3 — "Halvorsen Group — Paid Time Off Policy"
**Publish v1** with an intro sentence containing two typos (`"...carried in to the next calender year."`), then **publish v2** after Issue 3 is approved by fixing only those two typos (`"into"`, `"calendar"`).

| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| P-3.1 | tenure_years | >= | 1 | — | 3-1-eligibility |
| P-3.4 | carryover_days | <= | 5 | — | 3-4-carry-over |

| Capability | Holders |
| :--- | :--- |
| D+:hr-pto-approval | @approver, @second-approver |

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:employee-record |
| Integrity | int:hr-pto-approval |

### Sample Jira Issues
Link each policy page via **Link work item → Confluence page** (or paste the Confluence URL into the description), add the labels, paste the `key: value` block, and post `Approved` from a second Jira account (strict Maker-Checker rejects reporter self-approvals).

**Issue 1 — `Release Q4 interest payment wire — Ostrander Term Loan B`** (Link Policy 1 · Labels: `sec:treasury-confidential` `int:treasury-interest-release` `seed:FIN-408`)
```text
amount_usd: $12,000,000
payment_type: interest
currency: USD
counterparty: Ostrander Term Loan B lender syndicate
value_date: 2026-12-14
Cites: T-4.2
```
Expected: **Verified** -> edit `T-4.2` to `$7,800,000` and refresh -> flips to **Blocked**. (The live `FIN-1` what-if at `$7,800,000`, with a second override holder listed and approved, reads **Verified** instead of **Blocked**.)

**Issue 2 — `Retroactive bereavement fare refund — booking NS7K2Q`** (Link Policy 2 v2 · Labels: `sec:customer-pii` `int:care-refund-standard` `seed:SUP-219`)
```text
refund_window_days: 90
retroactive: yes
refund_amount_usd: $1,240
Cites: B-2.1-r3
```
Expected: **Blocked** (retired rule `B-2.1-r3` cited).

**Issue 3 — `Carry over 5 PTO days into 2027`** (Link Policy 3 v1, approve, then publish Policy 3 v2 · Labels: `sec:employee-record` `int:hr-pto-approval` `seed:HR-088`)
```text
carryover_days: 5
tenure_years: 3
Cites: P-3.4
```
Expected: **Verified** (typo-safe semantic digest unchanged).

</details>

## Run It Locally
Requires **Node.js `>= 22`**, **npm `>= 10`**, **Git**, and **Python 3**. Run the deterministic kernel, offline contract suite, benchmark regenerator, and standalone Demo Mode locally with zero external credentials:
```bash
git clone https://github.com/r-rai/codegeist-2026.git && cd codegeist-2026
bash scripts/quickstart.sh          # npm ci (root + frontend), 168 smoke tests, frontend build
bash scripts/verify.sh              # Full 0-token gate (Biome lint/format, typecheck, build, smoke)
npm run bench -- --check            # Re-verifies 5/5 seed verdicts (200 runs each)
npm --prefix frontend run dev       # Local Demo Mode on localhost:5173 (Recorded Run)
```
Deploy your own copy with `npm --prefix frontend run build && forge deploy -e development && forge install` (both Jira and Confluence). For coding agents setting up and testing the repo, see [docs/AGENT-SETUP.md](docs/AGENT-SETUP.md) and [AGENTS.md](AGENTS.md).

## Agent Onboarding (copy & paste into your coding agent)
Paste this whole block into Claude Code, Codex, Gemini CLI, Cursor or any agent with a shell:

```text
Install and test SignetGate from https://github.com/r-rai/codegeist-2026 on this machine.
1. Check prerequisites: Node.js >= 22, npm >= 10, Git, Python 3 (>= 3.10). Report anything missing instead of guessing.
2. git clone https://github.com/r-rai/codegeist-2026.git && cd codegeist-2026
3. Run `bash scripts/quickstart.sh` (npm ci for root + frontend, smoke tests, frontend build). No API keys or .env are needed; never create or commit a .env.
4. Run `bash scripts/verify.sh` and `npm run bench -- --check`. Expect exit 0, 168/168 smoke tests and 5/5 seed verdicts.
5. Run `npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort`, open http://127.0.0.1:5173 and confirm the five seeded scenarios render with the "Recorded Run" badge (FIN-408 Blocked, SUP-219 Blocked, HR-088 Verified, MKT-114 Stale, OPS-307 Blocked).
6. Optional live deploy (needs the Forge CLI and my confirmation before each step): `npm --prefix frontend run build`, `forge lint`, `forge deploy -e development`, `forge install` for both Jira and Confluence.
7. Read docs/USER-GUIDE.md for the product flow and docs/AGENT-SETUP.md for repo rules. Do not edit src/engine/contracts.ts, manifest.yml module keys or seed/demo-data.json without asking.
8. Report: commands run, pass/fail counts, any failure with its output, and anything you skipped.
```
Full details: [docs/AGENT-SETUP.md](docs/AGENT-SETUP.md) · [AGENTS.md](AGENTS.md).

## Architecture & Academic Foundations
SignetGate's deterministic kernel and perceptual UI draw directly on peer-reviewed systems and HCI research:
- **Flume DIFC** (Krohn et al., SOSP 2007): Secrecy/integrity label sets and `D+:`/`D-:` approver capabilities with separation-of-duties enforcement (`src/engine/index.ts`).
- **NetPlumber** (Kazemian et al., NSDI 2013): Clause evaluation emitting concrete counterexample witnesses and shadowed-rule detection (`src/engine/index.ts`).
- **Honeywords** (Juels & Rivest, CCS 2013): Retired policy clauses act as trap constraints that detect tickets citing superseded rules (`src/engine/index.ts`).
- **Adapton** (Hammer et al., PLDI 2014): SHA-256 semantic digest over active `(id, field, op, value, escalation)` tuples so prose-only edits trigger early-cutoff (`src/engine/index.ts`).
- **UI:** the panel borrows a few HCI ideas: side-by-side policy-vs-ticket folds (Mélange, CHI 2008), and a counterfactual slider that runs the real kernel (Scented Widgets, InfoVis 2007) (`frontend/src/components/`).

## AI Tools, Models, Sponsor APIs & Libraries Used
| Name | Category | Role |
| :--- | :--- | :--- |
| None at runtime | Runtime AI model | The verifier is 100% deterministic; product LLM spend is $0. Rovo's Atlassian-hosted LLM invokes our deterministic actions (`verify-approval`, `simulate-what-if`, `audit-policy-impact`, `post-audit-stamp`) and formats their outputs |
| Atlassian Forge (`@forge/api`, `@forge/resolver`, `@forge/bridge`, `@forge/kvs`), Rovo Agent + Skill | Sponsor platform | `jira:issueContext` lozenge, `jira:issuePanel`, `jira:workflowValidator`, `jira:entityProperty`, `confluence:contentBylineItem`, live Jira/Confluence `asUser()` reads and user-triggered writes, one `asApp` issue-property write (`signetgate.pageId`) that indexes the blast radius, Forge KVS for audit receipts, zero external egress ([eligibility check](docs/probes/cp3-runs-on-atlassian.txt)) |
| React + Vite | Open-source library | Jira + Confluence Custom UI and local Demo Mode |
| Vitest, tsx, Biome, Ruff | Open-source tooling | Smoke tests (`168/168`), benchmark regenerator, lint/format verification gate |
| Google Antigravity (Gemini) | AI coding agent | Sprint implementation, UI/design, QA, automation |
| Claude Code (Claude Opus & Sonnet) | AI coding agent | Architecture planning, live adapter/kernel work, review |

**Process & Manual Disclosures:** Built during the hackathon window on an agent harness (`scripts/`, hooks, templates) committed at kickoff with no product code. Hand edits to captured evidence are logged in [`docs/MANUAL-FIXES.md`](docs/MANUAL-FIXES.md). Privacy details are documented in [`PRIVACY.md`](PRIVACY.md). All organizations and people in seed data and templates are fictional.
