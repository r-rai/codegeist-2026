# SignetGate Privacy Policy

Last updated: December 21, 2026

SignetGate is an Atlassian Forge app for Jira and Confluence. It runs entirely on Atlassian's Forge platform. It has no external backend, makes no external network calls (`permissions.external.fetch` is not declared), and uses no third-party AI model.

## What the app reads
When a signed-in user opens the SignetGate panel, lozenge, Confluence byline or Rovo actions, the app reads, as that user, the Jira issue (fields, changelog, comments, remote links) and the linked Confluence policy page with its version history. This data is processed in memory to compute a verdict and is not copied anywhere else.

## What the app stores
- **Forge key-value storage** (inside the Atlassian installation): Confluence page IDs, the Jira issue keys that link to each policy page, and a per-issue marker holding the linked page ID.
- **Forge key-value storage, audit receipts:** per issue, the verdict, policy page ID and version, SHA-256 digests, the audit comment ID and a timestamp (key `audit-receipt:<issue key>`), kept app-private so Jira users cannot edit them.
- **Jira issue property** on issues the app has verified: `signetgate` (the linked page ID).

The app does not store names, email addresses, account IDs or other personal data.

## What the app writes
The app writes to Jira or Confluence only when a user asks it to: creating and linking a sample policy page, adding a remote link or description line, or posting an audit-stamp comment (in Rovo, only after the user clicks Confirm).

## Sharing and retention
No data leaves the Atlassian platform or is shared with the developer or any third party. Stored data stays within the customer's Atlassian site and the app's Forge storage. An admin can uninstall the app at any time.

## Contact
Use the customer support contact shown on the app's installation page.
