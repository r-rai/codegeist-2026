# SignetGate — Devpost Submission Copy

**Forge Installation Link:** Developer Console sharing link (production `v4.7.0`, Jira + Confluence), entered on the Devpost form
**Source:** https://github.com/r-rai/codegeist-2026
**Demo Video (YouTube):** Pending final public YouTube URL under 5:00 (inserted before final Devpost submit)
**Category:** Apps for Business Teams · **Bonus Prize:** Best Agents (Rovo)

---

## Inspiration
A $12 million interest wire in Jira still carries a green `Approved` comment even though Treasury tightened the Confluence ceiling to $7.8 million twenty minutes ago. Jira approvals are static text, so teams routinely release wires, refunds, and exceptions after the governing policy has already changed underneath them. LLMs excel at conversational triage, not $12M arithmetic or Confluence version pinning—so **SignetGate** pairs Rovo's conversational orchestration with a sub-millisecond deterministic kernel, SHA-256 rule digests, and zero external egress across Jira and Confluence before money or sensitive data moves.

---

## What It Does
SignetGate eliminates three silent approval failures for Finance, Support, Legal, and HR teams:
1. **Silent Policy Tightening:** Whenever a Confluence threshold changes, SignetGate flags affected Jira tickets (`Policy Gate` lozenge in Jira Details + `Blocked` / `Stale` side-by-side comparison) and routes overrides to the authorized committee.
2. **Obsolete-Rule Citations:** Clauses removed from earlier Confluence versions act as automatic traps, blocking requests that still cite superseded policy rules.
3. **Zero False Alarms on Typos:** Semantic SHA-256 hashing over active policy rules keeps existing approvals **Verified** when authors only fix prose or typos.

And on the Confluence side, **`SignetGate Policy`** sits right in the page byline—warning policy authors about shadowed rules, missing approver groups, and the **live Jira blast radius** before bad changes go unnoticed.

---

## How We Built It
SignetGate runs a pure, zero-dependency TypeScript verification kernel inside Atlassian Forge (`nodejs22.x`) using `api.asUser()` and Forge KVS (`@forge/kvs`) with **zero external network egress** (`permissions.external.fetch` omitted; `forge eligibility` reports production eligible for **Runs on Atlassian**, see `docs/probes/cp3-runs-on-atlassian.txt`).

- **Native + Forgiving Hydration:** Reads Jira custom fields (`customfield_*` mapped via `names`), changelog edit history (`TOCTOU` post-approval payload tampering detection), clause-referenced Jira fields, `Field | Value` tables or `key: value` lines, `Cites:` tokens, plain secrecy labels, and each author's latest `Approved` / `Revoked` comment ordered by `max(created, updated)` (with blockquote and negation spoofing guards) against full Confluence page version history within a shared `10s` deadline. Rejects personal Confluence spaces (`~*`), multiple ambiguous policy links, non-USD `*_usd` amounts, and comma-decimal ambiguities.
- **Enterprise Corporate Governance & Tamper Evidence:** Enforces **strict Maker-Checker** (`reporter !== approver`), optional **dual-control quorum** (`Governance | dual-control`), current-digest override binding (stale overrides stay **Blocked**), full SHA-256 digests covering clauses + `Capability | Holders` + `Release target` + payload, app-owned `signetgate_receipt` comment tamper detection, and a native **`jira:workflowValidator`** transition gate.
- **Deterministic Proof (`$0` Product LLM):** Reproduces `5/5` benchmark scenarios at `<1 ms` deterministic kernel latency (`docs/assets/bench.json`, excluding Atlassian REST fetch) and passes `141/141` smoke, contract, and governance tests (`docs/assets/smoke-report.json`).
- **Closed-Loop Governance:** Leads can preview safe limits in the **What-if simulator**, copy an executive escalation memo, or post a SHA-256 **Audit Stamp** directly as a Jira comment.

---

## Best Agents Bonus (Rovo)
**`SignetGate Auditor`** (`rovo:agent` + reusable `rovo:skill` `signet-policy-audit`) turns Rovo into a deterministic compliance co-pilot backed by **4 composable actions**. Because `signet-policy-audit` is packaged as a standalone **`rovo:skill`**, any custom Rovo agent across Finance, Legal, Support, HR, or JSM can mount these deterministic guardrails as tools:
1. **`verify-approval` (`GET`)**: Live-checks any Jira/JSM issue against its linked Confluence policy and names missing overrides or retired rules in executive-formatted currency.
2. **`simulate-what-if` (`GET`)**: Deterministically computes the exact max safe numeric boundary (or tests a proposed value) so Rovo never hallucinates policy math.
3. **`audit-policy-impact` (`GET`)**: Triages an entire Jira project queue (`"Audit project FIN"`) or inspects a Confluence policy's semantic diff and live Jira blast radius.
4. **`post-audit-stamp` (`CREATE`)**: Re-verifies live and, after the user clicks Rovo's native **Confirm** button, stamps a structured SHA-256 audit decision directly onto the Jira ticket.

---

## How It Meets the Technology Requirement
- **Built on Forge** (`nodejs22.x`), with Custom UI resources and no external backend.
- **Jira:** `jira:issuePanel` (with a 4-step first-time Guided Tour), a `jira:issueContext` status lozenge, a `jira:workflowValidator` transition gate, and live `asUser()` reads of fields, changelog, comments, and remote links.
- **Confluence:** a `confluence:contentBylineItem`, page version history, and a create-and-link policy page.
- **Rovo:** the `SignetGate Auditor` agent, the `signet-policy-audit` skill, and 4 actions backed by the deterministic kernel.

---

## Judge Setup Instructions (Zero Admin Config)
1. Install SignetGate into Jira and Confluence using the Forge installation link above, then accept the **Allow access** prompt the first time the panel loads.
2. Open any Jira issue (**••• / Apps → SignetGate**). On the setup card, pick any of the **3 Business-Team presets**—**Finance: Wire Cap**, **Support: Retired Rule (`v1→v2`)**, or **HR: Typo-Safe Edit**—and click **Create & link live policy** (creates the policy in an accessible shared, non-personal Confluence space) or search and link an existing Confluence page.
3. From a **second Jira account** (strict Maker-Checker rejects self-approval by the ticket reporter), comment `Approved` and click **Refresh**. On the Finance preset, the result is **Blocked** (`$4.2M` over the ceiling); on Support (`v1→v2`), it immediately flags retired clause `B-2.1-r3`.
4. Click **Open policy ↗** to jump straight into Confluence. **`SignetGate Policy`** in the Confluence page byline lists affected Jira issues with 1-click links back to Jira. Raise `T-4.2` to `$15,000,000` and publish—Jira now shows **Stale** because the sign-off predates the rule change.
5. Comment `Approved` again from the independent approver account (**Verified**), or fix a prose typo on the HR preset (**Verified**, text edit only). Then ask **Rovo → SignetGate Auditor**: *"What is the max safe value on this issue without an override?"*
6. *(Optional)* In **Project settings → Workflows**, add **SignetGate Policy Gate Validator** (`jira:workflowValidator`) to any release transition to block transitions unless live verification returns **Verified**. Full configuration, testing walkthroughs, and privacy policy are in `docs/IMPLEMENTATION-GUIDE.md` and `PRIVACY.md` in the repository.

---

## Challenges
- Policy versions come from Confluence history, but Jira comments carry no policy version. SignetGate pins each approval to the page version that was live when the comment was posted.
- A judge's site has none of our seeded issues, so the first-run path had to create its own policy page and sample data instead of assuming `FIN-1` exists.

## What's Next
- Pre-built policy templates for vendor procurement and data-retention exceptions alongside Finance, Support, and HR.
- Organization-wide audit export dashboard backed by immutable Forge KVS / event logs.
