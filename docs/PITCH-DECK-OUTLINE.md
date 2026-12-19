# SignetGate — Executive Pitch Deck Outline (5 Slides)

> **Rule:** 1 assertion headline + 1 visual per slide, `<= 30` body words per slide, zero raw table dumps, and zero internal engineering/disclosures prose.

## Slide 1 — Jira says "Approved" even after Confluence tightens the rule
- **Visual:** Split frame: Jira `Approved` comment on a `$12M` wire vs. Confluence policy ceiling cut from `$15M` to `$7.8M`.
- **Copy (`16` words):** Policies change in Confluence after Jira sign-off. Nothing checks whether existing approvals still hold.

## Slide 2 — Two-way gate across Confluence and Jira
- **Visual:** Composite capture: `docs/assets/cp3-confluence-byline.png` (`SignetGate Policy` byline showing `FIN-1 ↗: Blocked` blast radius) + `docs/assets/redesign-sidebar-360x844.png` Jira sidebar.
- **Copy (`21` words):** Warns Confluence authors which Jira approvals just broke, turns the Jira Details badge red, and routes overrides to the right committee.

## Slide 3 — One deterministic kernel powers Jira, Confluence, and Rovo
- **Visual:** Clean 3-box horizontal flow: `Jira + Confluence (asUser)` → `Zero-LLM Verifier (<1 ms kernel, $0)` → `Panel · Byline · 4-Action Rovo`.
- **Copy (`20` words):** Zero external servers, zero AI hallucinations, and under 1 ms kernel check—running natively inside Atlassian Forge.

## Slide 4 — Zero alert fatigue + human-confirmed Rovo actions
- **Visual:** Side-by-side: `HR-088` green on typo edit + `What-if simulator` `$7.8M` preview + Rovo `Confirm` audit stamp comment in Jira.
- **Copy (`22` words):** Typo fixes keep approvals valid, counterfactual previews find safe limits without math errors, and Rovo stamps verified decisions after confirmation.

## Slide 5 — Enterprise-ready, zero-egress governance
- **Visual:** 3 crisp stat callouts: `< 1 ms` kernel check · `$0` product LLM spend · `Runs on Atlassian` zero-egress.
- **Copy (`17` words):** Install from the Forge sharing link and test a live policy gate in 20 seconds.
