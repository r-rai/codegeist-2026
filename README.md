# SignetGate

SignetGate is a two-way policy gate for Jira and Confluence, backed by a deterministic Rovo auditor. Before a financial wire, customer refund, or HR exception moves forward, it verifies Jira approvals and payloads against the governing Confluence policy and its full revision history. Everything runs inside Atlassian Forge with zero external egress (**Runs on Atlassian** eligible) and **$0.00 product LLM spend**.

**Judged surfaces:**
- **Jira Details Lozenge (`jira:issueContext`)**: Always-visible `Verified` / `Blocked` / `Stale` / `Unverified` status badge right in the issue sidebar.
- **Jira Issue Panel (`jira:issuePanel`)**: Side-by-side policy vs. ticket comparison, native Jira custom field hydration, interactive **What-if simulator**, executive **Copy escalation brief**, and one-click **Post audit receipt**.
- **Confluence Policy Byline (`confluence:contentBylineItem`)**: Live Jira blast-radius inspector, shadowed-rule linter, and semantic vs. typo diff right under the Confluence page title.
- **Rovo Agent + Skill (`SignetGate Auditor`)**: 4 deterministic actions (`verify-approval`, `simulate-what-if`, `audit-policy-impact`, `post-audit-stamp` with native Rovo Confirm) plus reusable `rovo:skill`.

**Offline Demo Mode:** `npm --prefix frontend run dev`, then open `http://localhost:5173` (replays 5 seeded scenarios, clearly badged **Recorded Run**).

| Sidebar verdict (`360×844`, Recorded Run `FIN-408`) | Desktop workspace (`1440×900`, Recorded Run `FIN-408`) | Rovo Auditor (`Live Atlassian`, `FIN-1`) |
| :---: | :---: | :---: |
| ![SignetGate 360px Jira sidebar](docs/assets/redesign-sidebar-360x844.png) | ![SignetGate 1440px workspace](docs/assets/redesign-desktop-1440x900.png) | ![Rovo SignetGate Auditor live check](docs/assets/cp2-rovo-live.png) |

## 20-Second Judge Quickstart (No Admin Setup)
Install SignetGate into Jira and Confluence from the Forge installation link (read/write Jira & Confluence scopes + Forge KVS storage; zero external network egress).

1. **Allow access once:** Open any Jira issue, open **••• / Apps → SignetGate**, and accept the **Allow access** consent prompt if prompted.
2. **One-click live setup:** On an unlinked issue, SignetGate opens the **20s live setup** launchpad. Click **Create & link live policy (20s)** (or search & link any existing Confluence page). SignetGate creates a Confluence SOP page, attaches it to your Jira issue, seeds sample fields if the ticket is blank, and runs live verification immediately.
3. **Flip a rule live:** Post the comment `Approved`, refresh SignetGate to see **Blocked** (`$12,000,000` vs `$7,800,000` ceiling, with **Treasury Principal Committee** escalation), click the clause link to open Confluence (`SignetGate Policy` in the page byline shows linked Jira impact), raise `T-4.2` to `$15,000,000`, publish, and refresh Jira to watch the ticket flip to **Verified**.
4. **Ask Rovo:** Open **Ask Rovo → SignetGate Auditor** and try:
   - *"Can FIN-1 be released?"*
   - *"What is the max safe value on FIN-1 without an override?"*
   - *"Audit all open issues in project FIN for policy violations"*
   - *"Post a SignetGate audit stamp on FIN-1"* (triggers native Rovo **Confirm** dialog before writing to Jira).

## The Problem
Approvals in Jira are static comments. When Finance tightens a wire cap in Confluence, Support retires a legacy refund rule, or HR fixes a typo in a PTO policy, old Jira `Approved` comments sit untouched. Teams either ship out-of-policy releases or drown in false alarms whenever prose changes.

## What SignetGate Does
1. **Hydrates Jira + Confluence live under `api.asUser()`:** Reads native Jira custom fields (`customfield_*`), clause-referenced Jira metadata, `Field | Value` tables or `key: value` lines, `Cites:` tokens, secrecy labels, each person's latest `Approved` / `Revoked` comment (ignoring quoted blockquotes and negated approvals), and the linked Confluence policy's version history within a single `10s` deadline.
2. **Verifies deterministically with zero LLM guesswork:** Computes semantic SHA-256 policy digests (typo edits stay **Verified** without alert fatigue; rule or override-authority edits flag **Stale**), checks numeric & string rules with concrete deltas, catches retired-clause citations, and enforces separation of duties (a ticket reporter cannot self-endorse an override).
3. **Closes the governance loop across both products:** Surfaces live **Blocked** / **Verified** badges in Jira Details, shows Jira blast radius directly inside Confluence's page byline, and lets leads copy an executive escalation memo or post a SHA-256 **Audit Stamp** comment via Jira or Rovo.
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
| Offline smoke & contract tests (engine, adapter, hydrate, handlers, clipboard, seed) | 57/57 across 6 test files (20/20 adapter tests) | `docs/probes/cp2-adf/jira-issue.json` | `npm run test:smoke` |

<details>
<summary>Full 3-scenario manual reproduction kit (Finance, Support, HR)</summary>

In a **Capability | Holders** table, only an **@mention** grants the capability. Plain text, such as `Treasury Principal Committee`, names who to escalate to without granting override authority—and a ticket reporter's `Approved` comment never endorses their own override. Each author's latest `Approved` / `Revoked` comment is their single decision.

### Policy page 1 — "Meridian Treasury — Wire Release SOP"
| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T-4.1 | payment_type | == | interest | — | 4-1-payment-classification |
| T-4.2 | amount_usd | <= | $15,000,000 | treasury-principal-override | 4-2-interest-wire-ceiling |
| T-4.3 | amount_usd | <= | USD 25,000,000 | treasury-principal-override | 4-3-dual-control |

| Capability | Holders |
| :--- | :--- |
| D+:treasury-interest-release | @approver |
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
| D+:hr-pto-approval | @approver |

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:employee-record |
| Integrity | int:hr-pto-approval |

### Sample Jira Issues
Link each policy page via **Link work item → Confluence page** (or paste the Confluence URL into the description), add the labels, paste the `key: value` block, and post `Approved`.

**Issue 1 — `Release Q4 interest payment wire — Ostrander Term Loan B`** (Link Policy 1 · Labels: `sec:treasury-confidential` `int:treasury-interest-release` `seed:FIN-408`)
```text
amount_usd: $12,000,000
payment_type: interest
currency: USD
counterparty: Ostrander Term Loan B lender syndicate
value_date: 2026-12-14
Cites: T-4.2
```
Expected: **Verified** -> edit `T-4.2` to `$7,800,000` and refresh -> flips to **Blocked**.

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
The repository is private during the build window until submission.
```bash
git clone https://github.com/r-rai/codegeist-2026.git && cd codegeist-2026
bash scripts/quickstart.sh          # npm ci, smoke tests, frontend build
npm --prefix frontend run dev       # Local Demo Mode on localhost:5173 (Recorded Run)
npm run bench -- --check            # Re-verifies 5/5 seed verdicts
```
Deploy your own copy with `forge deploy -e development && forge install` (both Jira and Confluence).

## Architecture & Academic Foundations
SignetGate's deterministic kernel and perceptual UI draw directly on peer-reviewed systems and HCI research:
- **Flume DIFC** (Krohn et al., SOSP 2007): Secrecy/integrity label sets and `D+:`/`D-:` approver capabilities with separation-of-duties enforcement (`src/engine/index.ts`).
- **NetPlumber** (Kazemian et al., NSDI 2013): Clause evaluation emitting concrete counterexample witnesses and shadowed-rule detection (`src/engine/index.ts`).
- **Honeywords** (Juels & Rivest, CCS 2013): Retired policy clauses act as trap constraints that detect tickets citing superseded rules (`src/engine/index.ts`).
- **Adapton** (Hammer et al., PLDI 2014): SHA-256 semantic digest over active `(id, field, op, value, escalation)` tuples so prose-only edits trigger early-cutoff (`src/engine/index.ts`).
- **Mélange** (Elmqvist et al., CHI 2008), **VSUP** (Correll et al., CHI 2018), **Sketchy Rendering** (Wood et al., InfoVis 2012), and **Scented Widgets** (Willett et al., InfoVis 2007): Pleated side-by-side comparison, 4-state OKLCH palette, deterministic Mulberry32 strokes on unendorsed/stale cards, and a real-kernel counterfactual histogram slider (`frontend/src/components/`).

## AI Tools, Models, Sponsor APIs & Libraries Used
| Name | Category | Role |
| :--- | :--- | :--- |
| None at runtime | Runtime AI model | The verifier is 100% deterministic; product LLM spend is $0. Rovo's Atlassian-hosted LLM invokes our deterministic actions (`verify-approval`, `simulate-what-if`, `audit-policy-impact`, `post-audit-stamp`) and formats their outputs |
| Atlassian Forge (`@forge/api`, `@forge/resolver`, `@forge/bridge`, `@forge/kvs`), Rovo Agent + Skill | Sponsor platform | `jira:issueContext` lozenge, `jira:issuePanel`, `confluence:contentBylineItem`, live Jira/Confluence `asUser()` reads/writes, zero external egress (**Runs on Atlassian** eligible) |
| React + Vite | Open-source library | Jira + Confluence Custom UI and local Demo Mode |
| Vitest, vite-node | Open-source library | Smoke tests and benchmark regenerator |
| Google Antigravity (Gemini) | AI coding agent | Sprint implementation, UI/design, QA, automation |
| Claude Code (Claude Opus & Sonnet) | AI coding agent | Architecture planning, live adapter/kernel work, review |

**Process & Manual Disclosures:** Built during the hackathon window on an agent harness (`scripts/`, hooks, templates) committed at kickoff with no product code. Hand edits to captured evidence are logged in [`docs/MANUAL-FIXES.md`](docs/MANUAL-FIXES.md). All organizations and people in seed data and templates are fictional.
