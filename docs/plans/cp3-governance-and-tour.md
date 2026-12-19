# Work Order: Corporate Governance & Security Hardening (All 10 Controls) + First-Time Guided Tour

- **Status:** `done`
- **Checkpoint:** CP3 (pre-`freeze` full governance & UX upgrade on `main`)
- **Owner:** Antigravity
- **Plan File:** `docs/plans/cp3-governance-and-tour.md`

## 1. Goal
Implement all 10 corporate governance and application security findings from the CISO/SOX audit end-to-end across the kernel, live adapter, Forge storage/validator modules, and UI—plus an automatic, responsive 4-step **First-Time Guided Tour** when opening SignetGate for the first time.

## 2. SPEC §1 Compliance Check
- **Rubric Criteria Targeted:**
  - **Technological Implementation (20%, Tie-breaker #1):** Changelog TOCTOU payload-tampering detection, full governance SHA-256 digests (`clauses + capabilities + destination + governance`), current-digest override binding, tamper-evident app-stored audit receipts, and native `jira:workflowValidator` transition enforcement.
  - **Design (20%):** Non-intrusive 4-step first-time guided spotlight tour (`localStorage`-persisted with iframe fallback, `Skip`, keyboard `Esc`, and header `Tour` replay button) responsive from `360px` Jira sidebars to `1440px` workspaces.
  - **Potential Impact (20%) & Innovation (20%):** SOX-grade Maker-Checker / Dual-Control rules, personal-space & multi-policy substitution defense, and cryptographic payload+policy audit binding.
- **Rules / Conflict Check:**
  - **Zero new Forge OAuth scopes** (`permissions.scopes` unchanged -> minor deploy only, zero judge re-consent, `Runs on Atlassian` eligibility preserved).
  - **Zero relaxation in security (strict Maker-Checker by default):** User confirmed two distinct Atlassian accounts are configured (never commit real email addresses). Reporter self-approval (`comment.author.accountId === issue.fields.reporter.accountId`) is **unconditionally rejected** (`selfApprovalBlocked: true`), never added to `approvals`, and stripped from eligible approvers on all capabilities. Policies declaring `Governance | dual-control` or `Min approvers | N` additionally enforce quorum (`minApprovers >= 2`).
  - **Contract extensions documented:** Additive optional fields on `PolicyVersion` / `Approval` in `src/engine/contracts.ts` + new `jira:workflowValidator` module logged in `docs/HANDOFF.md` per `SPEC.md:3`; all 5 seed scenarios in `seed/demo-data.json` remain `5/5` parity (`npm run bench -- --check`).

## 3. Product LLM Spend Cap
| Provider / Model | Cap (USD) | Reset Window | Owner Approval |
| :--- | :--- | :--- | :--- |
| None (100% deterministic TypeScript kernel) | $0.00 | Event | SPEC §3 |

## 4. Ordered Steps & Exit Gates
1. **TDD RED — Governance & Security Suite (`tests/smoke/governance.test.ts`):**
   - Write failing tests covering all 10 audit observations:
     1. Post-approval Jira changelog tampering (`description` / clause-field / link edit after `Approved` invalidates prior approval) + `computePayloadDigest`.
     2. `computePolicyDigest` invalidates `earlyCutoff` when `Capability | Holders`, `Release target`, or `governance` rules change between revisions.
     3. Personal Confluence spaces (`~*`) rejected & multiple linked Confluence pages with `Clause` tables fail closed.
     4. Jira comment edits (`comment.updated > comment.created`) drive decision ordering, revocation, and `policyVersion` pinning.
     5. Policy-driven `maker-checker` (`reporter !== approver`) and `dual-control` / `minApprovers` quorum enforcement + single-user sign-off flag.
     6. Stale policy-version override (`D+:<escalation>` signed on old digest) cannot endorse violations after rule tightening (`Blocked`, not `Stale`).
     7. Unknown / truncated `Cites:` clause IDs absent from current policy fail closed (`honeyReport.tripped = true`) + multi-version retired-clause scan in `hydratePolicyPage`.
     8. Blast-radius open-ticket ordering, `totalLinkedCount` (`Showing 8 of N`), and `clearPolicyLink` cleanup on unlinked issues.
     9. App-owned `signetgate_receipt` property verification (detects edited/deleted Audit Stamp comments) + `workflowValidatorHandler` blocking transitions unless `verdict === 'verified'`.
     10. Thousands-grouped comma normalization (`"7,5"` stays string and fails closed instead of `75`; non-USD `currency` fails closed on `*_usd` fields).
   - Exit gate: `npm run test:smoke` fails ONLY on the new `governance.test.ts` expectations (RED confirmed).
2. **TDD GREEN — Kernel, Adapter, Store, Receipt & Workflow Validator (`src/`, `manifest.yml`):**
   - Implement minimal, clean production code across `src/engine/{contracts,index}.ts`, `src/adapter/{parse,hydrate}.ts`, `src/{store,summary,service,rovo,index}.ts`, and `manifest.yml` (`jira:workflowValidator` `signet-release-validator`).
   - Exit gate: `npm run typecheck && npm run test:smoke && npm run bench -- --check` PASS (`0` failures, `5/5` bench).
3. **UI — First-Time Guided Tour & Governance Callouts (`frontend/src/`):**
   - Build `frontend/src/components/GuidedTour.tsx` (4-step interactive spotlight coachmark auto-opening on first visit, highlighting Verdict, Mélange Policy-vs-Ticket Fold, What-if Simulator, and Technical Proof / Live Setup, with `Back`/`Next`/`Finish`/`Skip`, `Esc` support, safe `localStorage` persistence, and header `Tour` button).
   - Surface governance callouts in `App.tsx` & `ConfluencePolicyView.tsx` (post-approval payload edit alert, audit-stamp tamper alert, single-user sign-off / maker-checker / quorum callouts, payload SHA-256 in Technical proof, and `Showing X of Y linked` in Confluence byline).
   - Exit gate: `npm --prefix frontend run typecheck && npm --prefix frontend run build && forge lint` (`No issues found.`).
4. **Browser QA (`1440x900`, `390x844`, `360x844`):**
   - Verify first-time guided tour auto-opens on fresh visit, steps 1→4 focus each section cleanly, `Finish`/`Skip` persists across reload, `Tour` button replays, and `0` console/network/overflow errors across viewports; refresh desktopscreenshot if UI chrome changed.
   - Exit gate: `BROWSER_HOST_FACTS` verified.
5. **Forge Deploy, Docs & Final Submission Gates:**
   - Deploy `forge deploy -e development` and `forge deploy -e production`, verify `forge eligibility -e production` (`Runs on Atlassian` eligible), update `README.md` / `DEVPOST-SUBMISSION.md` / `SPEC.md` amendment note / `smoke-report.json`, and run `VERIFY_SUBMIT=1 bash scripts/verify.sh`.

## 5. Cut Lines (If Time Runs Low)
- If `forge lint` or `Runs on Atlassian` eligibility flags `jira:workflowValidator`, drop the manifest validator module while keeping all kernel/adapter/tamper-receipt controls intact.

## 6. Report-Back Block
- **Commits made:**
  - `76ec092` `feat(security,governance): implement all 10 SOX/CISO audit controls with strict maker-checker` (`manifest.yml`, `src/engine/{contracts,index}.ts`, `src/adapter/{parse,hydrate}.ts`, `src/{store,summary,service,rovo,index}.ts`, `tests/smoke/{governance,adapter}.test.ts`)
  - `d8a3ae3` `feat(ui): add first-time 4-step guided tour and governance tamper/quorum alerts` (`frontend/src/components/{GuidedTour,ConfluencePolicyView}.tsx`, `frontend/src/{App.tsx,styles.css}`)
  - Docs/assets close-out commit (pending hash below after final commit).
- **Gate (`bash scripts/verify.sh`) result:** `VERIFY_SUBMIT=1 bash scripts/verify.sh` PASS · `86/86` smoke tests across 7 files (`docs/assets/smoke-report.json`) · `npm run bench -- --check` `5/5` reproduced · `forge lint` `No issues found.`.
- **Deployed versions (dev / prod):** `development` **`v4.10.0`** / `production` **`v4.5.0`** (`forge eligibility -e production`: **Runs on Atlassian eligible**, zero new scopes, minor deploy only).
- **Browser QA (`http://localhost:5176`, `browser` on `flash`):**
  - Auto-opened `Guided tour · 1 / 4` on fresh visit; stepped cleanly through `1/4 -> 2/4 -> 3/4 -> 4/4` (active `.is-tour-target` highlight, Step 4 auto-opened `Technical proof` showing `Payload digest`), `Finish` persisted across reload, header `Tour` replayed cleanly, `Skip tour` closed cleanly.
  - `0` console errors, `0` failed `4xx/5xx` requests (of 50), `0` horizontal overflow at `1440x900`, `390x844`, and `360x844` (tour open and closed).
  - Refreshed `docs/assets/cp3-guided-tour.png`, `docs/assets/redesign-desktop-1440x900.png`, and `docs/assets/redesign-sidebar-360x844.png`.
- **Items done / deferred:** All 10 corporate governance/security controls + first-time 4-step Guided Tour done (zero deferred; zero relaxation on Maker-Checker).
- **Out-of-lock files touched:** None (`src/` + `manifest.yml` + `docs/probes/` Worker 1; `frontend/` Worker 2; `tests/` + `docs/assets/` + `README.md` Worker 3; `docs/` coordination/spec/pitch files).
- **Checkpoint `/usage` snapshot:** Not available inside this session. Product LLM spend `$0.00`.
