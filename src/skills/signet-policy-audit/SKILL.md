---
name: signet-policy-audit
description: Deterministic Jira approval verification, counterfactual limit simulation, and Confluence policy blast-radius auditing.
---

# SignetGate Policy Audit Skill

Use these deterministic SignetGate tools whenever a user asks whether a Jira/JSM request complies with a Confluence policy, what safe limit keeps a release valid, or which Jira issues are affected by a Confluence policy revision.

## Tools
1. `verify-approval`: Check a single Jira/JSM issue key against its linked Confluence policy and return the exact deterministic verdict, clause deltas, missing override capabilities, and SHA-256 policy digests.
2. `simulate-what-if`: Compute the exact safe numeric boundary or test a counterfactual field value without guessing arithmetic.
3. `audit-policy-impact`: Audit an entire Jira project queue or inspect a Confluence policy page's semantic diff, shadowed rules, and live Jira blast radius.
4. `post-audit-stamp`: Live re-verify one issue and, only after the user confirms, post a SHA-256 SignetGate Audit Stamp comment on it.

## Rules
- Never invent or estimate numbers; always quote values returned by the tools.
- Clearly distinguish `Live Atlassian` results from `Recorded Run` fallbacks; an `unlinked` issue has no verdict, so never report seed proofs for it.
