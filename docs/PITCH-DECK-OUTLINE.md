# SignetGate — Executive Pitch Deck Outline (5 Slides)

> **Rule:** 1 assertion headline + 1 visual per slide, `<= 30` body words per slide, zero raw table dumps, and zero internal engineering/disclosures prose (disclosures remain in `docs/DISCLOSURES.md` and `docs/MANUAL-FIXES.md`).

## Slide 1 — Green Jira ticks approve obsolete policies
- **Visual:** Zoomed split frame: Jira `Approved` comment vs. Confluence policy limit cut from `$15M` to `$7.8M`.
- **Copy (`16` words):** Policies change in Confluence after Jira sign-off. Nothing checks whether existing approvals still hold.

## Slide 2 — SignetGate flags invalid releases inside Jira
- **Visual:** `docs/assets/redesign-sidebar-360x844.png` showing `1 Approved → BLOCKED`, side-by-side policy delta, and `Who can approve`.
- **Copy (`20` words):** Opens right inside the Jira issue panel, compares every rule against the ticket, and routes overrides to the right committee.

## Slide 3 — One deterministic kernel powers Panel and Rovo
- **Visual:** Clean 3-box horizontal flow: `Jira + Confluence (asUser)` → `Zero-LLM Verifier (<1 ms, $0)` → `Jira Panel + Rovo Auditor`.
- **Copy (`24` words):** Zero external egress and zero LLM hallucinations. Same SHA-256 rule check runs in the issue sidebar and Rovo chat.

## Slide 4 — Built-in simulator and 60-second fresh-site onboarding
- **Visual:** One composite screenshot showing `What-if simulator` showing `BLOCKED → STALE` (the amount fits, but the sign-off predates the policy edit) above the `Copy Confluence policy table` / `Copy Jira fields` setup card.
- **Copy (`22` words):** Leads preview safe thresholds interactively, while judges test live on any blank Atlassian site in under sixty seconds.

## Slide 5 — Provably repeatable across five real-world failure modes
- **Visual:** 3 crisp stat callouts: `5 / 5` scenarios verified (`200×` each) · `< 1 ms` check latency · `$0` LLM spend.
- **Copy (`18` words):** Install via our Forge link today. Ship Jira approvals with deterministic Confluence policy proof.
