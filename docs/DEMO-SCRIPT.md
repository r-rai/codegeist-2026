# SignetGate — 120s Story Demo Script (+ 35s Judge Quick-Install)

> **Total Runtime:** `2:35` (`120s` core story + `35s` judge install walkthrough — well under Codegeist's `5:00` limit)
> **Spoken Word Budget:** `204` words in the 120s core (`~102 WPM`) + `46` words in the install walkthrough
> **Headline Numbers Spoken (Max 3):** **`$12M vs $7.8M`**, **`<1 ms`**, **`$0` LLM** (leave `5/5` bench matrix in `README.md`)
> **Framing & Audio:** `1.75×` zoomed capture focused on the Jira right-hand SignetGate sidebar and Confluence policy table (never unreadable full-screen desktop tables); recorded with clear spoken voiceover and uploaded/burned-in English captions. No third-party trademarks or copyrighted music.

---

## Pre-Recording 60-Second Reset
1. Log into the demo Jira + Confluence site using **fictional-named accounts only** (never personal account names).
2. Confirm **`FIN-1`** (`amount_usd: $12,000,000`, `Approved` comment present) links to **Meridian Treasury — Wire Release SOP** with `T-4.2` temporarily set to **`$15,000,000`** so opening `FIN-1` initially shows **VERIFIED**.
3. Confirm **`FIN-2`** cites retired clause `B-2.1-r3` (**BLOCKED**, retired policy rule), **`FIN-3`** links to a typo-fixed v2 HR policy (**VERIFIED**, text edit only), and **`FIN-4`** has no linked Confluence page (**Recorded Run**).

---

## Core 120-Second Story Beats

| Time | Zoomed Visual & Screen Action | Spoken Voiceover | Words |
| :--- | :--- | :--- | :---: |
| **`0:00–0:14`**<br>**The \$12M Hook** | **Zoom `1.75×` on Jira issue `FIN-1` + SignetGate sidebar.** `FIN-1` shows green `Approved` sign-off (`VERIFIED`). Cut/split to Confluence **Meridian Treasury SOP** editing `T-4.2` from `$15,000,000` down to **`$7,800,000`** and hitting **Publish**. | "A twelve-million-dollar interest wire in Jira already has green 'Approved' sign-off—twenty minutes after Treasury tightened the Confluence ceiling to seven point eight million. Normally, nobody re-checks that comment before the money moves." | 34 |
| **`0:14–0:44`**<br>**Live Flip & Simulator** | **Return to `FIN-1` sidebar (`1.75×` zoom).** Click **Refresh**. Verdict flips **`1 Approved → BLOCKED`**. Point cursor over **`Policy vs. ticket check`** (`T-4.2`: `$7.8M` vs `$12M`, `+$4.2M over`) and **`Who can approve: Treasury Principal Committee`**. Click **`Test limit (7,800,000)`** in the **What-if simulator** (preview shows `BLOCKED → STALE`: the amount now fits, but the sign-off predates the policy edit, so re-approval is still required), then **Reset** and click **Copy escalation brief**. | "Watch SignetGate catch it live inside Jira. One refresh flips the issue from approved to blocked, places the Confluence rule directly beside the ticket amount, and names the committee that can sign the override. Our built-in What-if simulator lets leads preview the safe limit before escalating." | 48 |
| **`0:44–1:14`**<br>**Retired Rules & Zero Alert Fatigue** | **Switch to `FIN-2` (`1.75×` zoom on sidebar).** Show **`BLOCKED`** + **`Retired policy rule cited: B-2.1-r3`**. **Switch to `FIN-3`.** Show **`VERIFIED`** + **`text edit only: rules unchanged, approval stays valid`**. | "Approvals fail in subtler ways too. On `FIN-2`, someone cited a retired refund rule—SignetGate catches the trap immediately. On `FIN-3`, HR fixed a typo in the Confluence policy, and SignetGate recognizes the rules didn't change, keeping the approval valid with zero alert fatigue." | 47 |
| **`1:14–1:42`**<br>**Rovo Multi-Issue Triage & Proof** | **Zoom `1.6×` on Rovo Chat.** Ask **`SignetGate Auditor`**: *"Triage FIN-1, FIN-2, and FIN-3 for release and draft escalations."* Show verbatim 3-issue verdict table. Cut `8s` to clean architecture graphic (1 deterministic kernel shared by Jira Panel + Rovo Action), then click open **`Technical proof`** drawer in sidebar (`<1 ms`, SHA-256 digests). | "Ask Atlassian Rovo to triage all three issues, and `SignetGate Auditor` calls the exact same deterministic verification engine—zero LLM guessing, zero external network calls, under one millisecond, and zero dollars in model cost." | 35 |
| **`1:42–2:00`**<br>**Honest Fallback & Close** | **Open unlinked `FIN-4` (`1.75×` zoom).** Show visible **`Recorded Run`** badge + **`60-second live setup template`** buttons (`Copy Confluence policy table`, `Copy Jira fields`). Close cleanly on `FIN-1` `BLOCKED` card. | "If a ticket has no linked policy yet, SignetGate never fakes a live check—it switches to a clearly badged Recorded Run and gives you one-click templates to test live in under a minute. SignetGate: ship Jira approvals with policy proof." | 40 |

---

## Optional 35-Second Judge Quick-Install Walkthrough (`2:00–2:35`)

| Time | Visual & Screen Action | Spoken Voiceover | Words |
| :--- | :--- | :--- | :---: |
| **`2:00–2:35`**<br>**<60s Fresh-Site Install** | Show the **Forge installation link**, install into a clean Jira + Confluence site, click **`Allow access`** once, open SignetGate on a blank Jira issue, click **`Copy Confluence policy table`** + **`Copy Jira fields`**, paste both, comment `Approved`, and click **Refresh** to see **Live** verification. | "Want to test SignetGate on your own site? Click our Forge installation link, allow read access once, and use the panel's built-in sixty-second setup buttons to paste a sample Confluence policy and plain key-value Jira fields. Comment 'Approved', hit Refresh, and watch it verify live." | 46 |

---

## Wording & Compliance Guardrails
- Never say `"jump to clause"` (Confluence links open the policy page without scrolling to headings).
- Make no MCP server claim (the Rovo integration is `rovo:agent` + `rovo:action`).
- Keep the **`Recorded Run`** badge clearly in frame whenever showing `FIN-4` or local Demo Mode footage.
