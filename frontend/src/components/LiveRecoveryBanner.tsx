interface LiveRecoveryBannerProps {
  issueKey?: string;
  reason: string;
  retrying: boolean;
  onRetry: () => void;
}

/**
 * Dedicated recovery banner for transient network, timeout, or HTTP 5xx failures.
 * Keeps issue context and offers Retry without ever showing policy-creation controls.
 */
export function LiveRecoveryBanner({
  issueKey,
  reason,
  retrying,
  onRetry,
}: LiveRecoveryBannerProps) {
  return (
    <section className="sg-recovery-banner" role="alert" aria-live="assertive">
      <div className="sg-recovery-head">
        <h2>
          Live verification failed temporarily{issueKey ? ` for ${issueKey}` : ''}
        </h2>
        <span className="sg-status-badge is-error">Transient error</span>
      </div>
      <p className="sg-recovery-copy">
        SignetGate could not complete the live Jira/Confluence check right now. No Confluence policy pages were changed.
      </p>
      <p className="sg-recovery-detail">{reason}</p>
      <div className="sg-recovery-actions">
        <button
          type="button"
          className="sg-btn sg-btn-primary"
          disabled={retrying}
          onClick={onRetry}
        >
          {retrying ? 'Retrying…' : 'Retry'}
        </button>
      </div>
    </section>
  );
}
