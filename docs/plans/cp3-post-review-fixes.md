# Work Order: Post-Review Merge, Redeploy and Last P2s

- **Status:** `active`
- **Checkpoint:** CP3 (before `freeze` tag, video and captures 01–04)
- **Owner:** Antigravity
- **Plan File:** `docs/plans/cp3-post-review-fixes.md`

## 1. Goal
Get the final E2E review fixes (branch `claude/exciting-kepler-c48fd2`, commits `4790813`..HEAD) merged and live on both environments, then close the two P2s that a judge can hit on a fresh site. Until the redeploy, the live Rovo project audit shows unlinked FIN-4 as `BLOCKED T-4.2, T-4.3` (seed data under a live key), which breaks evidence honesty in the demo.

## 2. SPEC §1 Compliance Check
- **Rubric Criteria Targeted:** working live app (Runs on Atlassian), Best Agents bonus (Rovo answers), evidence honesty.
- **Rules / Conflict Check:** no new scopes and no manifest change in steps 1–2. Step 3 adds no scope if the user lookup uses an already-granted Confluence read scope; if it needs a new one, skip step 3 (a scope change forces a major version and reinstall).

## 3. Product LLM Spend Cap
| Provider / Model | Cap (USD) | Reset Window | Owner Approval |
| :--- | :--- | :--- | :--- |
| None (deterministic engine; Rovo is Atlassian-hosted) | $0.00 | Event | SPEC §3 |

## 4. Ordered Steps & Exit Gates
1. **Merge (no code changes).** Review and merge `claude/exciting-kepler-c48fd2` into `main`. Do not rewrite or squash Claude's commits. Exit gate: `./scripts/verify.sh` PASS on `main`, `71/71` smoke, `VERIFY_SUBMIT=1 ./scripts/verify.sh` PASS.
2. **Redeploy both environments.** `npm --prefix frontend run build && forge deploy -e development && forge deploy -e production`. Exit gate, checked live on `one-atlas-ecqa.atlassian.net`:
   - Rovo `SignetGate Auditor` "Audit the open issues in project FIN" lists FIN-4 as `UNLINKED` with no clauses (not `BLOCKED`).
   - Confluence page `4096001` byline blast radius shows `$12,000,000 (requires <= $7,800,000)`, not `12000000`, and the badge reads `v4→v5: prose edit only`.
   - `forge eligibility -e production` still `Runs on Atlassian` eligible. Record the new version numbers in `docs/HANDOFF.md`.
   Then delete the matching line from HANDOFF `## Requests`.
3. **P2: capability holder shows as a raw `/people/` link in Rovo answers.** Seen once live (2026-12-19). Lead: `src/adapter/parse.ts:64-66` `extractMentions` falls back to the bare `attrs.id` (accountId) when a Confluence mention node has no `attrs.text`, which Confluence often omits; Rovo then renders the accountId as a profile link. Confirm by logging the holder cell ADF for page `4096001`. Fix the smallest way that works: resolve missing names with one batched user lookup per page (asUser, existing scopes only), falling back to `Unknown user` rather than an accountId. Exit gate: a smoke test with a text-less mention node fails on old code and passes; the live Rovo `verify-approval` answer for FIN-1 names people, not links.
4. **P2: "Create & link sample policy" puts the page in the first writable space** (live: `Employee Onboarding`). In `src/index.ts` `createAndLinkSamplePolicy` (~L83), try the space whose key equals the Jira project key (`issueKey` prefix) first, then keep the current fallback loop. Return the space name and show it in the panel's success message (`frontend/`, Worker 2). Exit gate: smoke test with mocked `requestConfluence` proving project-key space wins and the fallback still works; manual run on a throwaway issue, then **archive** the issue and **trash** the page (never permanent delete).

## 5. Cut Lines (If Time Runs Low)
- Steps 1–2 are mandatory before any recording. Cut step 4 first, then step 3; log whichever is cut as a known P2 in HANDOFF.
- Do not touch `src/engine/contracts.ts` (frozen) or weaken any fail-closed path in `hydrate.ts`.

## 6. Report-Back Block
- **Commits made:**
- **Gate (`bash scripts/verify.sh`) result:**
- **Deployed versions (dev / prod):**
- **Live checks (step 2 bullets):**
- **Items done / deferred:**
- **Out-of-lock files touched:**
- **Checkpoint `/usage` snapshot:**
