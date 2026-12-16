# Work Order: CP3 Final Push (independent review of v3.0.0 + top-1% fixes)

- **Status:** `active`
- **Branch:** `claude/final-push` (from `main` @ `611890f`, worktree `.claude/worktrees/practical-burnell-f2edfe`)
- **Owner:** Claude (review + P0/P1 fixes); Antigravity merges to `main` and deploys; user does sharing link, captures, video.

## Resume protocol (quota cut-off)
If a session ends mid-order: `git log --oneline main..claude/final-push`, read the checklist below, continue from the first unchecked item. Each fix is a separate commit so a partial branch is mergeable.

## Checklist
- [x] 1. Gate on `611890f`: typecheck, smoke, `bench --check`, `verify.sh` (HANDOFF said "Running", not PASS).
- [x] 2. Breaker persona (`reviewer`): spoofing, write paths (asApp vs asUser), manifest scopes, crash paths, contract parity, overclaims.
- [x] 3. Judge persona (`judge-auditor`): fresh-site first run, rubric scores, top-5 cheap wins, submission P0s.
- [x] 4. Fix every P0 and the cheap P1s; one commit each; re-run gate.
- [ ] 5. Update HANDOFF + AGENT-LOG; hand merge + `forge deploy -e production` to Antigravity/user.

## Findings
- Gate on `611890f`: PASS (57/57, bench 5/5 p50 0.128ms, `forge lint` 0). `forge eligibility -e production`: eligible (`docs/probes/cp3-runs-on-atlassian.txt`).
- Judge (`judge-auditor`, 39.5/50: Tech 8.5, Design 8, Impact 7.5, Innov 8.5, Pres 7). Fixed in `80686fd` + `89b4ec9`: README "flip to Verified" was really Stale; create-and-link overwrote descriptions; FIN-specific Rovo prompts; eligibility + 57/57 evidence; Devpost tech-requirement + challenges; demo reset re-approve step; "(20s)" labels.
- **Open, user-owned:** install link + YouTube URL in `docs/DEVPOST-SUBMISSION.md:3-4` (no fabricated URLs); LICENSE (not required by rules).
- Breaker (`reviewer`): BLOCK, 4 P0 + 9 P1 + 5 P2. Fixed in `e42c3a3` (fail-closed P0s) and `272b9bb` (P1s). Remaining low-priority items listed in `docs/HANDOFF.md` Recent Decisions.
- Live on dev 4.3.0: FIN-1/2/3 unchanged, CQL picker works, byline blast radius was empty (pre-existing since v3.0.0). Fixed with an indexed issue property, then verified live.

## Resume here (quota cut, 2026-12-16)
1. `src/adapter/parse.ts:415` NEGATED_APPROVAL_RE: "Approved, no concerns" / "Approved, looks good, nothing pending" read as NOT approved (fails closed, but a judge typing that sees Unverified). Fix: treat only negations that come *before* "approved" or right after it ("approved? no", "approved pending X", "approved but hold") as negation; add tests for both directions, including "Approved — not until legal signs" (must stay unapproved).
2. Re-run `judge-auditor` on `claude/final-push` (last score 39.5/50 on v3.0.0) and act on cheap findings.
3. Optional: live create-and-link on a scratch prose issue (then delete the issue + trash the page).
4. Antigravity: merge `claude/final-push` → `main`, `forge deploy -e production --approve MAJOR_VERSION_RULE`, re-run `forge eligibility` into `docs/probes/cp3-runs-on-atlassian.txt`.
