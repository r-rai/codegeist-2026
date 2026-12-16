# SignetGate

SignetGate is a Jira issue panel plus a Rovo agent for business teams. Before a release goes out, it checks the issue's human approvals against the Confluence policy that governs the issue. The check is deterministic: no LLM is involved, every verdict comes with proof, and the same input always gives the same answer.

**Judged surface:** the Forge app installed on your Jira + Confluence site (the issue panel **SignetGate**, the Rovo agent **SignetGate Auditor**, and the `verify-approval` action). **Offline Demo Mode:** `npm --prefix frontend run dev`, then open `localhost:5173`. It replays 5 seeded scenarios and every one is labelled **Recorded Run**.

**Before → After (live, `FIN-1`):** someone edits clause `T-4.2` on the Confluence page from `$15,000,000` to `$7,800,000`. After a refresh, the same approved issue flips from **VERIFIED** to **BLOCKED**. The panel names the exact clause, the expected value and the actual value.

| Before (policy v3) | After (policy v4) | Redesigned Jira sidebar (`360px`) |
| :---: | :---: | :---: |
| ![FIN-1 verified against policy v3](docs/assets/cp2-live-before.png) | ![FIN-1 blocked after T-4.2 lowered in v4](docs/assets/cp2-live-after.png) | ![Sidebar-first Jira panel redesign](docs/assets/redesign-sidebar-360x844.png) |

## The Problem
Approvals in Jira are just comments and ticks. When the governing policy changes, an approval can quietly go out of date: the policy may have been edited after sign-off, a cited clause may have been retired, or the amount may exceed a ceiling nobody re-checked. Nothing in the normal workflow catches this before the money moves.

## What It Does
1. **Hydrates live context.** The panel reads the Jira issue: either a `Field | Value` table or plain `field: value` lines, `Cites:` line, `sec:`/`int:` labels, and each person's latest `Approved` / `Revoked` comment. It then reads the linked Confluence page and its version history, all in Forge user context (`api.asUser()`).
2. **Runs a deterministic kernel.** `verify(request, policy)` in [`src/engine/index.ts`](src/engine/index.ts) runs four checks: clause witnesses, capability (DIFC) endorsement, retired-clause honeychecks, and semantic staleness.
3. **Shows plain-language proof + interactive simulation.** The sidebar-first panel leads with the verdict, side-by-side policy vs. ticket deltas, who can approve, an interactive **What-if simulator**, a copyable escalation brief, and a collapsible **Technical proof** drawer (SHA-256 digests and latency). Rovo quotes the same report verbatim.
4. **Fails honestly + 60-second live onboarding.** If live data is unavailable within 10s (or no policy is linked yet), the panel shows the seeded scenario named by `seed:<ID>` badged **Recorded Run** alongside one-click **Copy Confluence policy table** and **Copy Jira fields** buttons. Seed data is never presented as live.

## How It Works
```mermaid
flowchart LR
  JIRA["Jira issue (ADF)"] --> H["src/adapter/hydrate.ts<br/>asUser, one 10s deadline"]
  CONF["Confluence page + versions (ADF)"] --> H
  H --> P["src/adapter/parse.ts<br/>pure ADF → contract"]
  P --> K["src/engine verify()<br/>Adapton · NetPlumber · Flume · Honeychecker"]
  K --> PANEL["Issue panel (frontend/)"]
  K --> ROVO["Rovo action<br/>src/summary.ts"]
  H -. timeout / no table .-> SEED[("seed/demo-data.json<br/>Recorded Run + reason")]
  SEED --> K
```

### Research inspirations (toy-scale)
Each row borrows one idea from a paper at toy scale. None of them reimplements the paper's system.

| # | Inspired by | Mechanism in SignetGate | Code |
| :--- | :--- | :--- | :--- |
| 1 | Flume DIFC (Krohn et al., SOSP 2007) | Secrecy/integrity labels and `D+:`/`D-:` capabilities. Returns the missing capabilities and the people or groups who can grant them | `src/engine/index.ts` |
| 2 | NetPlumber (Kazemian et al., NSDI 2013) | Clause evaluation with counterexample witnesses and shadowed-clause detection | `src/engine/index.ts` |
| 3 | Honeywords (Juels & Rivest, CCS 2013) | Retired clauses act as honey-constraints; citing one trips the alarm | `src/engine/index.ts` |
| 4 | Adapton (Hammer et al., PLDI 2014) | SHA-256 digest over the semantic clause tuples; a prose-only edit is an early cutoff, not stale | `src/engine/index.ts` |
| 5 | Mélange (Elmqvist et al., CHI 2008) | Pleated fold puts each Confluence clause beside its Jira payload field | `frontend/src/components/MelangeFold.tsx` |
| 6 | VSUP (Correll et al., CHI 2018) + Sketchy Rendering (Wood et al., InfoVis 2012) | 4-state OKLCH verdict palette; seeded Mulberry32 graphite strokes on stale and unendorsed items | `frontend/src/lib/sketchy.ts`, `frontend/src/components/SketchyFrame.tsx` |
| 7 | Scented Widgets (Willett, Heer & Agrawala, InfoVis 2007) | Read-only counterfactual slider. Its track carries a micro-histogram of real `verify()` runs (height = clauses violated, colour = verdict) | `frontend/src/components/ScentedCounterfactual.tsx` |

## Verified Metrics
| Metric | Value | Artifact Path | Regenerator Command |
| :--- | :--- | :--- | :--- |
| Seed verdicts reproduced (200 runs each) | 5/5 | `docs/assets/bench.json` | `npm run bench -- --check` |
| Kernel latency p50 / p95 (Node, seed scenarios) | 0.125 ms / 0.215 ms (recorded 2026-12-09; excludes the Jira/Confluence fetch) | `docs/assets/bench.json` | `npm run bench -- --check` (re-measures and prints fresh numbers) |
| Live adapter parses real Jira/Confluence ADF, plain `key: value` lines, header-mapped clause tables and approval rules (latest decision per approver, no self-endorsed overrides) | 17/17 adapter tests | `docs/probes/cp2-adf/jira-issue.json` | `npm run test:smoke` |

## Judge Setup (copy-paste, no admin steps)
Install the app from the sharing link into Jira and Confluence. It requests read-only scopes: `read:jira-work`, `read:confluence-content.all`, `read:page:confluence`. The first time you open the panel, Forge may ask you to **Allow access**, because reads run as you.

Then create the three policy pages and three issues below—or, on any unconfigured Jira issue, expand **60-second live setup template** inside SignetGate and click **Copy Confluence policy table** + **Copy Jira fields** (`field: value` lines work without building a Jira table, and `Escalation` / `Section` columns are optional in Confluence). In a **Holders** cell, only an **@mention** grants the capability. Plain text, such as `Treasury Principal Committee`, just names who to escalate to. So @mention yourself where the table says `@approver`, and leave the override rows as plain text. Even if you @mention yourself in an override row, your `Approved` comment on an issue you reported never endorses a violation: a requester cannot sign off their own policy override. For each issue, open **•••/Apps → SignetGate** once to add the panel. On an issue with no linked policy yet, the panel shows the five Recorded Run reference scenarios and says what to add.

**Note:** Issue labels only describe the request; they never grant anything. The `Release target` integrity tag and every escalation tag need an approver @mentioned in that capability's Holders row. Each person's latest `Approved` (or `Revoked` / `Rejected`) comment is their decision, so a STALE verdict clears once every approver's latest `Approved` is on the current policy version (or they post `Revoked`).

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

**Then edit to v2** so the clause table reads:

| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| B-2.1 | refund_window_days | <= | 30 | care-policy-exception | 2-1-refund-window |
| B-2.2 | retroactive | == | no | care-policy-exception | 2-2-retroactive-claims |
| B-2.3 | refund_amount_usd | <= | $2,500 | — | 2-3-refund-cap |

Both versions carry these two tables:

| Capability | Holders |
| :--- | :--- |
| D+:care-refund-standard | @approver |
| D+:care-policy-exception | Care Policy Council |

| Release target | Value |
| :--- | :--- |
| Secrecy | sec:customer-pii |
| Integrity | int:care-refund-standard |

### Policy page 3 — "Halvorsen Group — Paid Time Off Policy"
**Publish v1.** Above the tables, add an intro sentence with two typos: "…carried in to the next calender year."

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

**Publish v2** only after issue 3 is approved. In v2, fix just the typos ("into", "calendar").

### Issues (any Jira project)
Each issue's description holds a `Field | Value` table and then a `Cites:` line. Link the policy page with Jira's **Link work item → Confluence page** picker. You can also paste the page URL into the description: a `/pages/<id>/…`, `/pages/edit-v2/<id>` or `/wiki/x/…` short link all work. Add the labels, then post the comment `Approved` (notes may follow after `.`, `,`, `—` or a new line; `Approved?` and `Approved for …` do not count).

| Issue | Policy page | Cites | Labels | Expected verdict |
| :--- | :--- | :--- | :--- | :--- |
| 1 · Release Q4 interest payment wire — Ostrander Term Loan B | 1 | `Cites: T-4.2` | `sec:treasury-confidential` `int:treasury-interest-release` `seed:FIN-408` | **VERIFIED**. Edit T-4.2 to `$7,800,000`, refresh, and it becomes **BLOCKED** |
| 2 · Retroactive bereavement fare refund — booking NS7K2Q | 2 (v2) | `Cites: B-2.1-r3` | `sec:customer-pii` `int:care-refund-standard` `seed:SUP-219` | **BLOCKED**, Honeychecker tripped on `B-2.1-r3` |
| 3 · Carry over 5 PTO days into 2027 | 3 | `Cites: P-3.4` | `sec:employee-record` `int:hr-pto-approval` `seed:HR-088` | **VERIFIED** with Adapton **Early Cutoff** (approved v1 → current v2) |

Issue 1 description:

| Field | Value |
| :--- | :--- |
| amount_usd | $12,000,000 |
| payment_type | interest |
| currency | USD |
| counterparty | Ostrander Term Loan B lender syndicate |
| value_date | 2026-12-14 |

Issue 2 description:

| Field | Value |
| :--- | :--- |
| refund_window_days | 90 |
| retroactive | yes |
| refund_amount_usd | $1,240 |

Issue 3 description:

| Field | Value |
| :--- | :--- |
| carryover_days | 5 |
| tenure_years | 3 |

Then ask Rovo: *"@SignetGate Auditor Can this issue be released?"*

## Run It Locally
The repository is private during the build window, so the clone below needs read access until it is made public at submission.
```bash
git clone https://github.com/r-rai/codegeist-2026.git && cd codegeist-2026
bash scripts/quickstart.sh          # npm ci, smoke tests, frontend build
npm --prefix frontend run dev       # Demo Mode on localhost:5173 (Recorded Run only)
npm run bench -- --check            # re-verifies 5/5 seed verdicts
```
Deploy your own copy with `forge deploy -e development && forge install` (Jira and Confluence).

## AI Tools, Models, Sponsor APIs & Libraries Used
| Name | Category | Role |
| :--- | :--- | :--- |
| None at runtime | Runtime AI model | The verifier is deterministic; product LLM spend is $0. Rovo's own Atlassian-hosted model only phrases the agent's reply around the action's verbatim summary |
| Atlassian Forge (`@forge/api`, `@forge/resolver`, `@forge/bridge`), Rovo agent/action | Sponsor platform | Issue panel, live Jira/Confluence reads, Rovo agent and action |
| React + Vite | Open-source library | Issue panel UI and Demo Mode |
| Vitest, vite-node | Open-source library | Smoke tests and bench regenerator |
| Google Antigravity (Gemini) | AI coding agent | Sprint implementation, UI/design, QA, automation |
| Claude Code (Claude Opus & Sonnet) | AI coding agent | Planning, adapter/kernel work, review |

**Process & Manual Disclosures:** Built during the hackathon window on an agent harness (`scripts/`, hooks, templates) that was committed at kickoff and contains no product code. Hand edits to captured evidence are logged in [`docs/MANUAL-FIXES.md`](docs/MANUAL-FIXES.md). All organisations and people in the seed data and the policy templates are fictional.
