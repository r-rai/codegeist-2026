# Work Order: CP3 Final Push (independent review of v3.0.0 + top-1% fixes)

- **Status:** `active`
- **Branch:** `claude/final-push` (from `main` @ `611890f`, worktree `.claude/worktrees/practical-burnell-f2edfe`)
- **Owner:** Claude (review + P0/P1 fixes); Antigravity merges to `main` and deploys; user does sharing link, captures, video.

## Resume protocol (quota cut-off)
If a session ends mid-order: `git log --oneline main..claude/final-push`, read the checklist below, continue from the first unchecked item. Each fix is a separate commit so a partial branch is mergeable.

## Checklist
- [ ] 1. Gate on `611890f`: typecheck, smoke, `bench --check`, `verify.sh` (HANDOFF said "Running", not PASS).
- [ ] 2. Breaker persona (`reviewer`): spoofing, write paths (asApp vs asUser), manifest scopes, crash paths, contract parity, overclaims.
- [ ] 3. Judge persona (`judge-auditor`): fresh-site first run, rubric scores, top-5 cheap wins, submission P0s.
- [ ] 4. Fix every P0 and the cheap P1s; one commit each; re-run gate.
- [ ] 5. Update HANDOFF + AGENT-LOG; hand merge + `forge deploy -e production` to Antigravity/user.

## Findings
(filled as reviews land)
