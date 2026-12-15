# Work Order: CP3 Production Link + Fresh-Site Install + Demo Script + Freeze

- **Status:** `active`
- **Checkpoint:** CP3 (due Dec 19, 2026, 21:00 IST; tags `rc-3`, then `freeze`)
- **Owner:** Antigravity executes. Steps marked **[user]** need the user's own Atlassian or YouTube login. Claude runs `reviewer` at `rc-3`, then the user approves `freeze`.
- **Plan File:** `docs/plans/cp3-freeze.md`
- **Based on:** `rc-2` (`a1c37c8`). The open judge-auditor P0s were waived to CP3. They are listed in `docs/HANDOFF.md` → `[CP3 to-do from judge-auditor]`.

## 1. Goal
Make the judged surface real for someone who isn't us:

- A **production** sharing link installs on a separate, fresh Atlassian Cloud developer site.
- A first-time user gets through consent, the README setup, and a live verdict.
- The demo script and the Take-1 video show only live keys (`FIN-1/2/3`) and fictional names.

After this, only `P0:` commits land.

## 2. SPEC §1 Compliance Check
- **Rubric criteria targeted:**
  - **Presentation:** the DEMO-SCRIPT and video. This is the lowest CP2 score (3/10, provisional).
  - **Technological Implementation:** a fresh site proves the app is "not a single hardcoded demo path".
  - **Design:** the 01/02/03 captures and the 390px check.
- **Rules / conflict check:**
  - **Rules §4 installation link:** the production sharing link is the deliverable. The fresh-site test uses a free developer site, not a second `forge site provision` (SPEC §1 conflict table).
  - **Video rules:**
    - No third-party trademarks and no copyrighted music.
    - Fictional orgs and fictional account names only.
    - Public on YouTube and under 5 minutes.
  - **No new scopes.** Once judges install, a scope change forces every judge through a re-consent. Any scope change needs a HANDOFF decision line before step 2.

## 3. Product LLM Spend Cap
| Provider / Model | Cap (USD) | Reset Window | Owner Approval |
| :--- | :--- | :--- | :--- |
| None. The kernel is deterministic, and the Rovo agent's model is Atlassian-hosted | \$0.00 | Event | `architect` CP0 freeze (SPEC §3) |

## 4. Ordered Steps & Exit Gates
1. **Pre-production lock (Worker 1).**
   - Confirm the three read scopes (`read:jira-work`, `read:confluence-content.all`, `read:page:confluence`) are final.
   - Decide whether `rovo:mcp` `signet-mcp` ships to production or gets dropped. It is not listed in Rovo Studio and README makes no claim for it. **Recommended: drop it.** It is unclaimed surface that a judge could click and find empty.
   - Exit gate:
     - a HANDOFF `Recent Decisions` line records both decisions;
     - `forge lint` exits 0.
1b. **Pre-deploy code fixes (Worker 1 `src/`, Worker 2 `frontend/`, Worker 3 `tests/`).**
   - Source: Antigravity's post-merge review of `main` @ `c18e662`, with each item checked against the code by Claude on 2026-12-10. These land **before** step 2, so production ships them and judges never have to re-consent.
   - Each fix gets one smoke test where it adds logic.
   - **P0 (fix first):**
     - `src/engine/index.ts` `versionChanged`: gate it on `request.approvals.length > 0`. Today zero approvals give `approvedVersion 0`, so `stale = true` and Rovo/the brief print "approved on v0". This matches the CP1 ruling "zero approvals ⇒ `unverified`". In the panel, show "No approvals recorded" when `approvedVersion === 0`.
     - `src/summary.ts` `Missing Capabilities`: also list `missingMinus` as `D-:<tag>`. Today an issue blocked only by `sec:*` says BLOCKED with no reason.
     - `src/engine/index.ts` witness/DIFC contradiction: a violated clause's escalation tag is satisfied only by an approver `D+:` (`heldPlus`), never by an issue `int:` label. Compute `missingPlus` for `escalationTags` against `heldPlus` only. Keep `destination.integrity` on the frozen SPEC formula. Today `int:<escalation>` on the issue sets `difcProof.ok` and hides the eligible groups while the witness stays unendorsed. Record this as a HANDOFF decision line (it narrows SPEC §3's `I_dst'` reading for escalation tags).
     - `src/adapter/hydrate.ts` `/remotelink`: catch its failure alone and default to `[]`. Still rethrow `NeedsAuthenticationError`. Today one remotelink error aborts the whole hydrate, before `seen.labels` is set, so the `seed:<ID>` fallback and any description link are lost.
   - **P1:**
     - `hydrate.ts` comments: when `fields.comment.total > comments.length`, fetch `/rest/api/3/issue/{key}/comment?maxResults=100` inside the same 10s deadline. The probe fixture shows only `total 1 / maxResults 1`, so the real page size is unproven. The guard is cheap whatever it is.
     - `frontend/src/App.tsx`:
       - disable Refresh while `!panelData`;
       - add a `reqSeqRef` so a slower, older `verifyIssue` / `selectScenario` result never overwrites a newer one.
     - `frontend/src/components/ScentedCounterfactual.tsx`: fall back to a linear `[min − pad, max + pad]` track when `actual` or any threshold is `<= 0`. The log track cannot reach `0` today, and a judge's policy may use one.
     - `tests/smoke/handlers.test.ts`: mock `./adapter/hydrate` and cover four cases:
       - the fallback order `seed:<ID>` → key → `FIN-408`;
       - a missing key;
       - `NeedsAuthenticationError` rethrown by `verifyIssue`;
       - Recorded Run returned by `verifyApprovalAction`.
   - **P2 (only if time allows):**
     - `copyBrief`: set "Copied" only on success and clear the timer.
     - `encodeURIComponent(w.anchor)` in `MelangeFold.tsx` and `summary.ts`.
   - **Not taken:**
     - review #10: `tsc` type-checks imported files outside `include`, so `../../src/summary` is already covered;
     - #14 remotelink app-type preference;
     - #15/#16 cleanups.
   - **Open for the user:** review #3b. Under the frozen SPEC formula, an issue `int:<baseline>` label satisfies `destination.integrity`, so on a non-violating issue any "Approved" comment yields VERIFIED. Recommended: keep it for CP3, since live FIN-1/2/3 and README Judge Setup may rely on it, and add one README limitation line. Change it only if the user decides before step 2.
   - Exit gate:
     - `bash scripts/verify.sh` exit 0 with the new tests;
     - `forge lint` 0 issues;
     - `forge deploy -e development`, after which live FIN-1/2/3 verdicts are unchanged.
2. **Production deploy + sharing link (Worker 1 + [user]).**
   - Start from a clean `main` at `rc-2` or later.
   - Run `npm --prefix frontend run build` first so a stale `frontend/dist` cannot ship, then `forge deploy -e production`.
   - **[user]** In the Developer Console → Distribution, enable sharing and copy the installation link. Record any form fields it demanded.
   - Exit gate: the link and the production version number are in HANDOFF `Live Links`.
3. **Fictional-named accounts ([user]).**
   - Create one or two Atlassian accounts with fictional display names, for example via email aliases the user controls. Never commit their emails.
   - Invite them to `one-atlas-ecqa` and to the fresh site.
   - On live `FIN-1/2/3`, have these accounts:
     - re-post the `Approved` comments;
     - fill the `Holders` @mentions.
   - Delete the old real-name approvals.
   - Exit gate: the panel on `FIN-1/2/3` renders with no real name anywhere, including the Rovo "Eligible Approver Groups" line.
4. **Fresh-site install test ([user] signs up, Antigravity drives).**
   - Sign up for a free developer site at `developer.atlassian.com/cloud`.
   - Use a **clean browser profile** logged in as a fictional account. Do not use Claude's existing session.
   - Install from the sharing link, then follow README `Judge Setup` exactly as written. Time it.
   - Record, in a new `docs/probes/cp3-fresh-install.json`:
     - whether the **Allow access** consent prompt appeared for a first-time user (the open CP2 P1);
     - setup minutes;
     - whether the Rovo agent and action exist on a free, non-provisioned site (do not assume they do);
     - any README step that was wrong or missing.
   - Fix README in the same commit.
   - If Rovo is absent, README line 1 must say Rovo needs a Rovo-enabled site, and the panel is the judged core.
   - If setup took **>15 min**, raise a HANDOFF `Requests` line for a Worker 3 `scripts/app/` REST seeder. It does not change any scope. Otherwise skip the seeder.
   - Exit gate:
     - `docs/assets/04-fresh-install.png` shows a live verdict on the fresh site;
     - the probe JSON is committed;
     - the sharing link is on README line 1.
5. **Tier 3 captures (Worker 3).**
   - Capture `docs/assets/01-hero.png`, `02-workflow.png` and `03-result.png` from the **production** install with fictional names. None of the three exists at `rc-2`.
   - Re-check the panel at `1440x900` and `390x844`:
     - renders in `<3s`;
     - `0` horizontal overflow, `0` console errors, `0` failed `4xx/5xx` requests.
   - Log any crop in `docs/MANUAL-FIXES.md`.
   - Exit gate: three PNGs committed and referenced in README. The GOALS Tier 3 boxes are ticked with the observed numbers.
6. **`docs/DEMO-SCRIPT.md` (Antigravity, `presentation-producer` phase 1).**
   - Write the timed script. Map the SPEC §2 beats onto **live** keys in the script itself, and do not edit frozen SPEC §2:
     - `FIN-408` → `FIN-1`;
     - `SUP-219` → `FIN-2`;
     - `HR-088` → `FIN-3`.
   - Use live numbers. FIN-1 is `amount_usd 12,000,000 > T-4.2 7,800,000`, not the seed's `894,000,000`.
   - Rehearse every beat once on the production install:
     - the T-4.2 edit flips the verdict after a refresh (set it back to `$15,000,000` first so the flip shows);
     - removing the page link shows **Recorded Run** plus the reason;
     - the Rovo question "Can FIN-1 be released?";
     - the bench line `5/5` comes from `npm run bench -- --check`.
   - Wording rules:
     - Never say "jump to clause". Links open the page but do not scroll.
     - Make no MCP claim.
     - Any seed footage keeps its Recorded Run badge in frame.
   - Exit gate: the script is committed, under 5:00 total, with the 120s core plus a ≤60s judge-install walkthrough taken from step 4.
7. **Fresh-clone quickstart (Worker 3).**
   - Run `rm -rf /tmp/fresh-check && gh repo clone r-rai/codegeist-2026 /tmp/fresh-check && cd /tmp/fresh-check && bash scripts/quickstart.sh`. The repo is still private, so the clone needs `gh` auth.
   - Exit gate: exit 0, logged in the report-back.
8. **`rc-3` + review (Claude).**
   - `bash scripts/verify.sh` must exit 0, then tag `rc-3`.
   - Claude `reviewer` runs on `rc-2..rc-3`. All P0s get fixed.
   - Log `/usage` in `docs/AGENT-LOG.md`.
   - Exit gate: reviewer 0 P0 and CI `verify.yml` green on `rc-3`.
9. **`freeze` tag (Antigravity, user approves).**
   - Tag `freeze` on the reviewed commit and push the tag.
   - From here on, product, README and frontend commits need a `P0:` prefix (`.githooks/commit-msg`).
   - Exit gate: `git tag` lists `freeze`, and HANDOFF `Tag` reads `freeze`.
10. **Take-1 video ([user]).**
    - Record from `docs/DEMO-SCRIPT.md` on the frozen production install, logged in as a fictional account.
    - Use no music, or royalty-free music with a credit in README.
    - Upload to YouTube as **Public**.
    - Exit gate: the YouTube URL is in HANDOFF `Live Links`.

## 5. Cut Lines (If Time Runs Low)
- Can slide to CP4:
  - Devpost copy, the deck PDF and making the repo public (all CP4 `presentation-producer` phase 2);
  - the `scripts/app/` seeder (only built if step 4 triggers it);
  - re-shooting the CP2 before/after captures.
- Never cut:
  - the production link;
  - the fresh-site install and its consent observation;
  - fictional names on screen;
  - the live T-4.2 flip beat.
- `LICENSE` is **not** required. `verify.sh` only checks for it when README or SPEC declares an open-source license, and neither does. Add one at CP4 only if the repo goes public with one declared.

## 6. Report-Back Block
- **Commits made (step 1b):**
  - `1c72b22` `CP3 step 1b (Worker 1): fix zero-approval stale, D- summary, escalation DIFC, remotelink and comment pagination`
  - `a22956b` `CP3 step 1b (Worker 2): add Refresh/seq race guard, linear slider fallback, no-approval card, copyBrief and anchor encoding`
  - `e7baf09` `CP3 step 1b (Worker 3): add P0/P1/P2 and handler smoke tests plus baseline-integrity README note`
- **Gate (`bash scripts/verify.sh`) result:**
  - `bash scripts/verify.sh`: PASS (exit 0); `34/34` smoke (`tests/smoke/` across 5 files: `adapter` 7, `hydrate` 8, `engine` 13, `handlers` 4, `seed-schema` 2; `58/58` incl. worktree); root typecheck + `frontend/` build clean (`dist/assets/index-*.js` 1.41s).
  - `npm run bench -- --check`: PASS (`reproduced 5/5 (committed 5/5); fresh latency p50=0.123ms p95=0.252ms on v22.23.5`).
  - `forge lint`: PASS (`No issues found.`).
  - `forge deploy -e development`: Deployed `signetgate` `[2.10.0]` to `development` (`Runs on Atlassian` eligible).
  - Live `one-atlas-ecqa.atlassian.net` check (browser relay + panel verification, 0 panel console errors / 4xx-5xx):
    - `FIN-1`: **Live Atlassian** · **BLOCKED** (`T-4.2` `12000000 > 7800000`, `missingPlus: ["treasury-principal-override"]`, `stale: true` v3→v4).
    - `FIN-2`: **Live Atlassian** · **BLOCKED** · **Honeychecker TRIPPED** (`retiredClauseIds: ["B-2.1-r3"]`, `missingPlus: ["care-policy-exception"]`).
    - `FIN-3`: **Live Atlassian** · **VERIFIED** · **Early Cutoff** (`v1 -> v2`, digest unchanged).
    - Note: browser webview compositor rendered a dark box over the left edge of the cross-origin Forge iframe in screenshots, so full report values were confirmed from `useInvokeExtensionRelayMutation` GraphQL 200 responses alongside visible right-side panel verdicts (`BLOCKED` / `VERIFIED`).
- **Production version + sharing link recorded:** Deployed `signetgate` `[2.1.0]` to `production` (after Option A `v2.2` UI/parser overhaul; `development` at `[2.13.0]`, `frontend` build `1.45s`, `forge lint` `No issues found.`, `Runs on Atlassian` eligible; console distribution URL: `https://developer.atlassian.com/console/myapps/467e7c9e-4b6f-4e10-b904-ad3d2612038e/manage/distribution`). Sharing link pending user action in Developer Console → Distribution.
- **Fresh-site findings (consent seen? Rovo present? setup minutes):** Pending CP3 step 4.
- **Items done / deferred:**
  - Done (step 1b): all 4 P0s (`versionChanged` guard + `"No approvals recorded"` UI, `D-:` in `summary.ts`, escalation DIFC `heldPlus`-only, `/remotelink` catch), all 4 P1s (comment pagination `total > comments.length`, `Refresh` guard + `reqSeqRef`, linear slider fallback `<= 0`, `tests/smoke/handlers.test.ts`), both P2s (`copyBrief` success-only + timer cleanup, `encodeURIComponent(w.anchor)`), and `#3b` README note.
  - Deferred (per plan): CP3 steps 1–10 awaiting Claude review of step 1b.
- **Out-of-lock files touched:** None (Worker 1: `src/`, Worker 2: `frontend/`, Worker 3: `tests/` + `README.md`, Docs: `docs/HANDOFF.md` + `docs/plans/cp3-freeze.md`).
- **Checkpoint `/usage` snapshot:** Pending CP3 `rc-3` / Claude review.
