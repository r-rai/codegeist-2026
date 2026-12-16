# Work Order: CP3 Top-1% Winning Upgrade (Two-Way Governance + 4-Action Rovo + Hardening)

- **Status:** `done` (independent review + fixes: `docs/plans/cp3-final-push.md`)
- **Checkpoint:** CP3 Pre-Freeze Upgrade (prior to sharing link distribution & `freeze` tag)
- **Owner:** Antigravity executes Phases 1–5; user executes production sharing link, fictional-name site checks, fresh-site install, and final YouTube recording.
- **Plan File:** `docs/plans/cp3-top1-upgrade.md`
- **Supersedes Freeze Timing On:** `docs/plans/cp3-freeze.md` (which remains the reference for user-owned steps 2b–4, 5, 9–10 after `v3.0.0` deploys).

## 1. Goal
Elevate SignetGate from a passive Jira sidebar calculator + 1-action Rovo agent into a closed-loop, zero-admin, two-way Atlassian governance product before distributing the production sharing link:
- **Zero-friction live adoption:** native Jira custom field hydration, zero-prefix secrecy labels, and a 20-second 1-click **Create & link live policy** launchpad + CQL policy picker.
- **Active two-way Jira <-> Confluence surfaces:** always-visible `jira:issueContext` status lozenge (`dynamicProperties`), `confluence:contentBylineItem` policy linter & live Jira blast-radius inspector, and in-panel **Post audit receipt**.
- **Best Agents (Rovo) differentiation:** 4 deterministic Rovo actions (`verify-approval`, `simulate-what-if`, `audit-policy-impact`, `post-audit-stamp` with HitL Confirm) + `rovo:skill` (if accepted cleanly by `forge lint`).
- **Red-team security & UX polish:** eliminate approval spoofing, `Refresh` deadlock, shadowed-threshold counterfactuals, Honeychecker override false positives, Adapton escalation-digest bypass, Confluence v20+ sort bug, and AI-slop copy across docs/briefs.

## 2. SPEC §1 & Invariant Compliance
- **Zero external network egress:** `permissions.external.fetch` stays omitted (`Runs on Atlassian` eligible).
- **Product LLM spend:** `$0.00` (deterministic TS kernel + Atlassian-hosted Rovo agent).
- **Frozen contracts:** `src/engine/contracts.ts` remains byte-identical.
- **Zero admin setup:** Uses `jira:issueContext`, `confluence:contentBylineItem`, and `@forge/kvs` (no `jira:workflowValidator`, no Org Admin Teamwork Graph).
- **Pre-sharing consent window:** Production sharing link has not been distributed yet, so manifest/scope updates incur zero judge re-consent.

## 3. Ordered Phases & Exit Gates
1. **Phase 1 (Engine, Parser, Adapter, Summary):** Harden `src/engine/index.ts`, `src/adapter/parse.ts`, `src/adapter/hydrate.ts`, `src/summary.ts` (see `docs/HANDOFF.md` § Recent Decisions).
2. **Phase 2 (KVS, Manifest & 4-Action Rovo):** Install `@forge/kvs`, add `src/store.ts`, `src/rovo.ts`, upgrade `manifest.yml` + `src/index.ts`, validate `forge lint` = 0.
3. **Phase 3 (Frontend Dual-Surface & Sidebar De-Clutter):** Add `ConfluencePolicyView.tsx`, fix `App.tsx`, `MelangeFold.tsx`, `ScentedCounterfactual.tsx`, `QuickSetupCard.tsx`, `clipboard.ts`, `styles.css`.
4. **Phase 4 (Smoke Tests, Gates, Deploy & Browser QA):** Expand `tests/smoke/`, pass `typecheck` / `test:smoke` / `bench --check` / `verify.sh` / `forge lint`, deploy `development` + `production`, verify live & Demo Mode (`1440x900`, `390x844`, `360x844`).
5. **Phase 5 (Doc & Copy Overhaul):** Rewrite `README.md`, `docs/DEMO-SCRIPT.md`, `docs/DEVPOST-SUBMISSION.md`, `docs/PITCH-DECK-OUTLINE.md`, update `docs/HANDOFF.md` & `docs/AGENT-LOG.md`, and re-run full `verify.sh`.
