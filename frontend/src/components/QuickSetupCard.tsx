import { useEffect, useRef, useState } from 'react';
import { copyTextSafely, markdownTablesToHtml } from '../lib/clipboard';
import { NO_PAGE_ACCESS } from '../../../src/summary';

const CONFLUENCE_POLICY_TEMPLATE = `| Clause | Field | Operator | Value | Escalation | Section |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T-4.1 | payment_type | == | interest | — | 4-1-payment-classification |
| T-4.2 | amount_usd | <= | $7,800,000 | treasury-principal-override | 4-2-interest-wire-ceiling |

| Capability | Holders |
| :--- | :--- |
| D+:treasury-principal-override | Treasury Principal Committee |`;

// Confluence pastes text/html tables as native tables; the markdown stays as the text/plain fallback.
const POLICY_TEMPLATE_HTML = markdownTablesToHtml(CONFLUENCE_POLICY_TEMPLATE);

const JIRA_FIELDS_TEMPLATE = `amount_usd: $12,000,000
payment_type: interest
currency: USD
Cites: T-4.2`;

interface QuickSetupCardProps {
  requestedKey?: string;
  fallbackReason?: string;
  defaultOpen?: boolean;
}

/**
 * <60s Fresh-Judge Onboarding helper: copies ready-to-paste Confluence policy tables
 * and plain key:value Jira issue fields so any judge testing on a blank site sees live
 * verification in under a minute.
 */
export function QuickSetupCard({ requestedKey, fallbackReason, defaultOpen = false }: QuickSetupCardProps) {
  const [copiedWhich, setCopiedWhich] = useState<'policy' | 'fields' | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy(which: 'policy' | 'fields', text: string, html?: string) {
    const ok = await copyTextSafely(text, html);
    if (!ok) return;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    setCopiedWhich(which);
    timerRef.current = setTimeout(() => {
      setCopiedWhich(null);
      timerRef.current = null;
    }, 1800);
  }

  return (
    <details className="sg-setup-card" open={defaultOpen}>
      <summary className="sg-setup-summary">
        <span>
          {requestedKey
            ? `Live check unavailable for ${requestedKey} — showing Recorded Run`
            : 'Live setup template'}
        </span>
        <span className="sg-setup-cta">Test live in &lt;60s</span>
      </summary>
      <div className="sg-setup-body">
        {fallbackReason && (
          <p className="sg-setup-reason">Reason: {fallbackReason}</p>
        )}
        <ol className="sg-setup-steps">
          {fallbackReason?.startsWith(NO_PAGE_ACCESS) ? (
            <li>Ask the page owner for view access, or link a policy page you can open, then click <strong>Refresh</strong>.</li>
          ) : (
            <>
              <li>Paste the sample table into any Confluence page and publish.</li>
              <li>Paste the fields + Confluence page URL into this Jira issue, comment <code>Approved</code>, and click <strong>Refresh</strong>.</li>
            </>
          )}
        </ol>
        <div className="sg-setup-actions">
          <button
            type="button"
            className="sg-btn sg-btn-secondary"
            onClick={() => void handleCopy('policy', CONFLUENCE_POLICY_TEMPLATE, POLICY_TEMPLATE_HTML)}
          >
            {copiedWhich === 'policy' ? 'Copied policy table' : 'Copy Confluence policy table'}
          </button>
          <button
            type="button"
            className="sg-btn sg-btn-secondary"
            onClick={() => void handleCopy('fields', JIRA_FIELDS_TEMPLATE)}
          >
            {copiedWhich === 'fields' ? 'Copied Jira fields' : 'Copy Jira fields'}
          </button>
        </div>
      </div>
    </details>
  );
}
