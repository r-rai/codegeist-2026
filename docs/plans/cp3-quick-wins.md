# Work Order: CP3 High-ROI Quick Wins (Two-Way UX, Clean Rovo Output, 3 Presets, Brand Icons & Pitch Polish)

- **Status:** `done`
- **Checkpoint:** CP3 (pre-`freeze` polish on `main`)
- **Owner:** Antigravity
- **Plan File:** `docs/plans/cp3-quick-wins.md`

## 1. Goal
Ship all five zero-scope-change hackathon quick wins before cutting the `freeze` tag:
1. Replace raw compiler debug syntax (`actual=...; anchor=#...; endorsed=false`) in Rovo's `formatActionSummary` and `simulate-what-if` output with executive currency/clause formatting (`fmtValue`).
2. Expand 1-click fresh-site onboarding (`createAndLinkSamplePolicy` + `QuickSetupCard`) from a single Treasury template to **3 Business-Team presets** (**Finance: Wire Cap**, **Support: Retired Rule `v1→v2`**, **HR: Typo-Safe PTO `v1`**) so judges can test all departments and research mechanisms live in 60 seconds without manual multi-version page authoring.
3. Close the two-way Jira ↔ Confluence navigation loop (`Open policy ↗` always available in `MelangeFold` and post-create notice even when `Verified`/`Stale`; clickable Jira issue keys in `ConfluencePolicyView` blast radius; guided next-step prompt after policy creation; `Before → SignetGate` contrast card visible on live `Blocked`/`Stale` issues).
4. Replace stock Forge tutorial SVG URLs in `manifest.yml` with a bundled custom SignetGate shield-keyhole icon (`resource:main;signetgate-icon.svg`).
5. Sharpen `README.md`, `docs/DEVPOST-SUBMISSION.md`, and `docs/DEMO-SCRIPT.md` (`rovo:skill` composability for *Best Agents*, CISO/CFO trust framing, clean local clone instructions, and refreshed screenshots without raw CP2 debug syntax).

## 2. SPEC §1 Compliance Check
- **Rubric Criteria Targeted:**
  - **Technological Implementation (20%, Tie-breaker #1):** 3 live presets across Finance, Support (`v1→v2` Honeychecker), and HR (`v1` typo-safe setup) prove the app is not a single hardcoded demo path.
  - **Design (20%):** Bundled custom brand icon across Jira/Confluence modules, unbroken two-way Jira ↔ Confluence navigation, guided onboarding banner, and visible live `Before → SignetGate` proof.
  - **Potential Impact (20%) & Best Agents Bonus:** Executive-readable Rovo outputs and explicit reusable `rovo:skill` positioning.
  - **Presentation (20%):** Refreshed visual assets and sharpened Devpost/demo copy.
- **Rules / Conflict Check:**
  - **Zero new Forge scopes** (`permissions.scopes` unchanged -> minor deploy only, zero user re-consent, `Runs on Atlassian` eligibility preserved).
  - **Frozen contracts untouched:** `src/engine/contracts.ts`, `manifest.yml` module keys (`signet-panel`, `verify-approval`, `signet-auditor`), and `seed/demo-data.json` remain byte-identical.
  - **Fictional orgs/names only** in UI, presets, and captured screenshots; any crop logged in `docs/MANUAL-FIXES.md`.

## 3. Product LLM Spend Cap
| Provider / Model | Cap (USD) | Reset Window | Owner Approval |
| :--- | :--- | :--- | :--- |
| None (deterministic TS kernel; Rovo LLM is Atlassian-hosted) | $0.00 | Event | SPEC §3 |

## 4. Ordered Steps & Exit Gates
1. **Worker 1 + Worker 3 (TDD — Rovo summary formatting & 3-preset `sample-policy` + `createAndLinkSamplePolicy`):**
   - Write failing tests in `tests/smoke/engine.test.ts` and `tests/smoke/handlers.test.ts` for:
     - `formatActionSummary` & `simulateWhatIfAction` formatting currency/scalars cleanly via `fmtValue` without `endorsed=false` or `anchor=#` raw debug tokens;
     - `buildSamplePolicyPreset` / `descriptionWithSampleFields` for `'finance'`, `'support'` (`v1` + `v2` retiring `B-2.1-r3`), and `'hr'` (`v1` typo-ready PTO policy without self-blocking `int:` destination requirement);
     - `createAndLinkSamplePolicy` executing `POST` (`v1`) + immediate `PUT` (`v2`) when `preset === 'support'` and defaulting to `'finance'` when omitted.
   - Confirm RED failure via `npm run test:smoke`, implement minimal changes in `src/summary.ts`, `src/rovo.ts`, `src/sample-policy.ts`, and `src/index.ts`, then confirm GREEN.
   - Exit gate: `npm run typecheck && npm run test:smoke` PASS.
2. **Worker 2 + Worker 1 (`frontend/` two-way UX, 3-preset picker, live `Before → SignetGate`, bundled SVG icon in `manifest.yml`):**
   - Add `frontend/public/signetgate-icon.svg` and reference `icon: resource:main;signetgate-icon.svg` on `jira:issuePanel`, `jira:issueContext`, and `confluence:contentBylineItem` in `manifest.yml`.
   - Update `QuickSetupCard.tsx` with a compact 3-preset selector (`Finance: Wire Cap`, `Support: Retired Rule`, `HR: Typo-Safe Edit`).
   - Update `MelangeFold.tsx` header with an always-available `Open policy ↗` link when `policyPageUrl` is present (even when `witnesses.length === 0`).
   - Update `App.tsx` to pass `preset` to `createAndLinkSamplePolicy`, show a guided next-step message + inline `Open policy ↗` action in `createdNotice`, and display the `Before → SignetGate` contrast card on live `Blocked`/`Stale` issues with recorded approvals.
   - Update `ConfluencePolicyView.tsx` so blast-radius issue keys open `${siteOrigin}/browse/${item.key}` via `bridge.router.open`.
   - Exit gate: `npm --prefix frontend run typecheck && npm --prefix frontend run build && forge lint` (`0` errors, `0` warnings).
3. **Worker 3 (Local Browser QA & Screenshot Refresh):**
   - Start `localhost:5173`, verify `1440x900`, `390x844`, and `360x844` in `browser` (`Model: "flash"`) (`0` console errors, `0` 4xx/5xx, `0` horizontal overflow), and refresh `docs/assets/redesign-desktop-1440x900.png` and `docs/assets/redesign-sidebar-360x844.png`.
   - Exit gate: `BROWSER_HOST_FACTS` verified cleanly.
4. **Worker 1 + Worker 3 (Forge Deploy, Eligibility & Live Verification / Rovo Capture):**
   - Deploy `forge deploy -e development` and `forge deploy -e production`.
   - Verify `forge eligibility -e production` remains **Runs on Atlassian** eligible and update `docs/probes/cp3-runs-on-atlassian.txt`.
   - Verify live on `one-atlas-ecqa.atlassian.net` (Rovo `SignetGate Auditor` clean witness formatting + Confluence `4096001` byline clickable issue links) and refresh `docs/assets/cp2-rovo-live.png` (logging any region crop in `docs/MANUAL-FIXES.md` with zero real user names in frame).
   - Exit gate: `forge eligibility -e production` eligible + live verification recorded.
5. **Docs & Final Submission Gates (`README.md`, `docs/DEVPOST-SUBMISSION.md`, `docs/DEMO-SCRIPT.md`):**
   - Update pitch copy (`rovo:skill` reusable tool differentiator, CISO/CFO deterministic + Rovo contrast, 3-preset quickstart, clean `Run It Locally` wording).
   - Regenerate `docs/assets/smoke-report.json` (`npm run test:report`), verify `npm run bench -- --check` (`5/5`), and run `VERIFY_SUBMIT=1 bash scripts/verify.sh`.
   - Fill Report-Back Block, update `docs/HANDOFF.md` & `docs/AGENT-LOG.md`, mark work order `done`, and stop for review.

## 5. Cut Lines (If Time Runs Low)
- If `forge lint` rejects `resource:main;signetgate-icon.svg` on `jira:issueContext`, keep `resource:main;signetgate-icon.svg` on supported modules or retain HTTPS icon URL without blocking deploy.
- If the browser sandbox has no active login session on `one-atlas-ecqa.atlassian.net` for re-shooting `cp2-rovo-live.png`, keep code + local captures shipped and note live Rovo re-capture alongside the user's fictional-account screenshot pass.

## 6. Report-Back Block
- **Commits made:**
  - `2cd4f43` `feat(rovo,sample-policy): format Rovo witnesses cleanly and add 3-team live presets` (`src/summary.ts`, `src/rovo.ts`, `src/sample-policy.ts`, `src/index.ts`, `tests/smoke/{engine,handlers}.test.ts`)
  - `c15916f` `feat(ui,manifest): add two-way Jira/Confluence links, 3-preset picker, live Before/After, and bundled brand icon` (`manifest.yml`, `frontend/public/signetgate-icon.svg`, `frontend/src/{App.tsx,styles.css}`, `frontend/src/components/{MelangeFold,QuickSetupCard,ConfluencePolicyView}.tsx`)
  - `2920cae` `docs(pitch,assets): refresh live Rovo/Confluence captures, 76/76 smoke report, and Best Agents pitch` (`README.md`, `docs/{DEVPOST-SUBMISSION,DEMO-SCRIPT,PITCH-DECK-OUTLINE,MANUAL-FIXES}.md`, `docs/probes/cp3-runs-on-atlassian.txt`, `docs/assets/{cp2-rovo-live.png,cp3-confluence-byline.png,redesign-desktop-1440x900.png,redesign-sidebar-360x844.png,smoke-report.json}`)
- **Gate (`bash scripts/verify.sh`) result:** PASS (`76/76` smoke tests across 6 files, root + `frontend/` typecheck PASS, `frontend/` Vite build PASS `1.40s`, `npm run bench -- --check` `5/5` reproduced, `forge lint` `No issues found.`, `VERIFY_SUBMIT=1 bash scripts/verify.sh` PASS; `src/engine/contracts.ts` and `permissions.scopes` untouched).
- **Deployed versions (dev / prod):** `development` **`v4.9.0`** / `production` **`v4.4.0`** (`forge eligibility -e production`: **Runs on Atlassian eligible**).
- **Live & browser QA evidence:**
  - Local Demo Mode (`http://localhost:5176` via `browser` on `flash`): `1440x900`, `390x844`, and `360x844` verified with `0` console errors, `0` failed `4xx/5xx` requests, and `0` horizontal overflow; refreshed `docs/assets/redesign-desktop-1440x900.png` and `docs/assets/redesign-sidebar-360x844.png`.
  - Live `https://one-atlas-ecqa.atlassian.net` (`development` `v4.9.0`, read-only via `browser` on `flash`): confirmed custom blue shield-keyhole icon next to `Policy Gate: Blocked` in Jira Details (`FIN-1`) and `SignetGate Policy` in Confluence byline (`4096001`), confirmed `FIN-1 ↗` clickable link in Confluence `Linked Jira blast radius`, confirmed Rovo `SignetGate Auditor` (`Can FIN-1 be released?`) renders currency-formatted 5-column Markdown table (`$12,000,000`, `<= $7,800,000`, `Treasury Principal Committee`, `Live Atlassian`) with zero `endorsed=false` or `anchor=#` debug tokens, and refreshed lossless cropped `docs/assets/cp2-rovo-live.png` + `docs/assets/cp3-confluence-byline.png` (logged in `docs/MANUAL-FIXES.md`).
- **Items done / deferred:** All 5 quick wins done (zero deferred).
- **Out-of-lock files touched:** None (`src/` + `manifest.yml` + `docs/probes/` Worker 1; `frontend/` Worker 2; `tests/` + `docs/assets/` + `README.md` Worker 3; `docs/` coordination/pitch files; frozen `src/engine/contracts.ts` untouched).
- **Checkpoint `/usage` snapshot:** Not available inside this session. Product LLM spend `$0.00`.
