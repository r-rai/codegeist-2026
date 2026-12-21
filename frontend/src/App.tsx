import {
  type Approval,
  type ApprovalRequest,
  computePayloadDigest,
  type PolicyClause,
  type PolicyDoc,
  type Scalar,
  type Scenario,
  type SeedFile,
  type Verdict,
  type VerificationReport,
  verify,
} from "@signet/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import rawSeed from "../../seed/demo-data.json";
import {
  formatCapabilityLabel,
  formatFieldLabel,
  formatGroupDisplay,
  formatScalar,
} from "../../src/presentation";
import { type FallbackKind, formatEscalationBrief } from "../../src/summary";
import { CompactVerdictView } from "./components/CompactVerdictView";
import { ConfluencePolicyView } from "./components/ConfluencePolicyView";
import { GuidedTour, markTourCompleted } from "./components/GuidedTour";
import { LiveAnnouncer, useLiveAnnouncer } from "./components/LiveAnnouncer";
import { LiveRecoveryBanner } from "./components/LiveRecoveryBanner";
import { MelangeFold } from "./components/MelangeFold";
import {
  type PolicySearchHit,
  QuickSetupCard,
  type SamplePreset,
} from "./components/QuickSetupCard";
import { ScentedCounterfactual } from "./components/ScentedCounterfactual";
import { SketchyFrame } from "./components/SketchyFrame";
import { VerdictIndicator } from "./components/VerdictIndicator";
import { copyTextSafely } from "./lib/clipboard";
import { toUserError, validateHttpsUrl, verificationStateKey } from "./lib/errorRecovery";
import {
  classifyClientError,
  detectJiraSurface,
  type ForgeContextLike,
  type JiraSurface,
  type LiveClientError,
  pickPrimaryCallout,
  resolveEffectiveFallbackKind,
} from "./lib/surface";
import { getActiveTourSteps, hasSimulatableNumericField } from "./lib/tour";

type ForgeBridge = typeof import("@forge/bridge");

const seed = rawSeed as unknown as SeedFile;

const FORGE_CONTEXT_TIMEOUT_MS = 10_000;

export interface PanelPayload {
  report: VerificationReport;
  requestedKey?: string;
  fallbackReason?: string;
  fallbackKind?: FallbackKind;
  versionsTruncated?: boolean;
  commentsTruncated?: boolean;
  candidateLinkCount?: number;
  policySpaceKey?: string;
  createdSpaceName?: string;
  createdSpaceKey?: string;
  createdPreset?: SamplePreset;
  selfOverrideSuppressed?: boolean;
  selfApprovalBlocked?: boolean;
  tamperedApprovers?: string[];
  payloadDigest?: string;
  receiptTampered?: boolean;
  tamperedReceiptDetail?: string;
  orphanedEscalations?: string[];
  policyPageUrl?: string;
  input?: { request: ApprovalRequest; policy: PolicyDoc };
  scenario: {
    id: string;
    narrative: string;
    title: string;
    policyTitle: string;
    payload: Record<string, Scalar>;
    approvals: Approval[];
    clauses: PolicyClause[];
  };
}

const VERDICT_META: Record<Verdict, { label: string; headline: string }> = {
  verified: {
    label: "Verified",
    headline: "All policy rules and approvals hold",
  },
  stale: {
    label: "Stale",
    headline: "Policy rules changed after sign-off; re-approval required",
  },
  blocked: {
    label: "Blocked",
    headline: "Hold release: breaks an active policy rule or lacks required override",
  },
  unverified: {
    label: "Unverified",
    headline: "No recorded approval on this ticket yet",
  },
};

function currentClausesFor(scenario: Scenario): PolicyClause[] {
  const sorted = [...scenario.policy.versions].sort((a, b) => a.version - b.version);
  return sorted.length > 0 ? sorted[sorted.length - 1].clauses : [];
}

function isEmbeddedIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function getForgeContextWithTimeout(
  bridge: ForgeBridge,
  timeoutMs = FORGE_CONTEXT_TIMEOUT_MS,
): Promise<{ issueKey?: string; contentId?: string; surface: JiraSurface }> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    const ctx = await Promise.race([
      bridge.view.getContext(),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`Forge view.getContext() timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
    if (!ctx || typeof ctx !== "object") {
      throw new Error("Forge view.getContext() returned an empty context");
    }
    const forgeCtx = ctx as ForgeContextLike;
    const ext = forgeCtx.extension;
    return {
      issueKey: ext?.issue?.key,
      contentId: ext?.content?.id,
      surface: detectJiraSurface(forgeCtx),
    };
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

async function buildSeedPayload(
  scenario: Scenario,
  opts?: { requestedKey?: string; fallbackReason?: string; fallbackKind?: FallbackKind },
): Promise<PanelPayload> {
  const [report, payloadDigest] = await Promise.all([
    verify(scenario.request, scenario.policy, { fallbackUsed: true }),
    computePayloadDigest(
      scenario.request.payload,
      scenario.request.citedClauseIds,
      scenario.request.labels,
    ),
  ]);
  return {
    report,
    payloadDigest,
    requestedKey: opts?.requestedKey,
    fallbackReason: opts?.fallbackReason,
    fallbackKind: opts?.fallbackKind,
    input: { request: scenario.request, policy: scenario.policy },
    scenario: {
      id: scenario.id,
      narrative: scenario.narrative,
      title: scenario.request.title,
      policyTitle: scenario.policy.title,
      payload: scenario.request.payload,
      approvals: scenario.request.approvals,
      clauses: currentClausesFor(scenario),
    },
  };
}

export default function App() {
  const [mode, setMode] = useState<"detecting" | "forge" | "confluence" | "demo">("detecting");
  const [jiraSurface, setJiraSurface] = useState<JiraSurface>("issue-panel");
  const [confluencePageId, setConfluencePageId] = useState<string | undefined>(undefined);
  const [selectedId, setSelectedId] = useState<string>(seed.scenarios[0].id);
  const [liveIssueKey, setLiveIssueKey] = useState<string | undefined>(undefined);
  const [panelData, setPanelData] = useState<PanelPayload | null>(null);
  const [liveError, setLiveError] = useState<LiveClientError | null>(null);
  const [loadingLive, setLoadingLive] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [postingReceipt, setPostingReceipt] = useState(false);
  const [postedStateKey, setPostedStateKey] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const tourTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<{ message: string; url: string } | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  const bridgeRef = useRef<ForgeBridge | null>(null);
  const liveSeqRef = useRef(0);
  const seedSeqRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState(false);
  const [manualCopyText, setManualCopyText] = useState<string | null>(null);
  const { polite, assertive, announce } = useLiveAnnouncer();

  const currentStateKey = verificationStateKey(panelData);
  const receiptPosted = Boolean(
    postedStateKey && currentStateKey && postedStateKey === currentStateKey,
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (mode === "confluence") return;
    if (loadingLive || refreshing) {
      announce("Checking Jira issue against linked Confluence policy…");
    }
  }, [mode, loadingLive, refreshing, announce]);

  const activeSeedScenario = useMemo(
    () => seed.scenarios.find((s) => s.id === selectedId) ?? seed.scenarios[0],
    [selectedId],
  );

  const isCompactSurface = mode === "forge" && jiraSurface === "issue-context";
  const effectiveFallbackKind = resolveEffectiveFallbackKind(mode, liveError, panelData);
  const isTransientError = effectiveFallbackKind === "transient_error";
  const isUnlinkedPolicy = effectiveFallbackKind === "unlinked_policy";
  const isAccessOrConsent =
    effectiveFallbackKind === "no_access" || effectiveFallbackKind === "consent_required";
  const hasSimulator = useMemo(
    () => hasSimulatableNumericField(panelData?.input),
    [panelData?.input],
  );
  const activeTourSteps = useMemo(() => getActiveTourSteps(hasSimulator), [hasSimulator]);
  const tourBlocked = isCompactSurface || isTransientError || isAccessOrConsent;
  const effectiveTourOpen = tourOpen && !tourBlocked && activeTourSteps.length > 0;
  const clampedTourStep =
    activeTourSteps.length > 0 ? Math.min(Math.max(tourStep, 0), activeTourSteps.length - 1) : 0;
  const activeTourTarget = effectiveTourOpen
    ? (activeTourSteps[clampedTourStep]?.id ?? null)
    : null;

  useEffect(() => {
    if (!effectiveTourOpen) return;
    if (activeTourTarget === "proof") {
      setProofOpen(true);
    } else if (activeTourTarget === "simulator") {
      setSimulatorOpen(true);
    }
  }, [effectiveTourOpen, activeTourTarget]);

  function closeTour() {
    markTourCompleted();
    setTourOpen(false);
  }

  function startTour() {
    if (tourBlocked || activeTourSteps.length === 0) return;
    if (isUnlinkedPolicy) {
      setSamplesOpen(true);
    }
    setTourStep(0);
    setTourOpen(true);
  }

  function handleTourStepChange(nextIndex: number) {
    const clamped =
      activeTourSteps.length > 0 ? Math.min(Math.max(nextIndex, 0), activeTourSteps.length - 1) : 0;
    const nextStepId = activeTourSteps[clamped]?.id;
    if (nextStepId === "proof") {
      setProofOpen(true);
    } else if (nextStepId === "simulator") {
      setSimulatorOpen(true);
    }
    setTourStep(clamped);
  }

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const seq = ++liveSeqRef.current;
      setLoadingLive(true);
      if (isEmbeddedIframe()) {
        setMode("forge");
        let detectedKey: string | undefined;
        try {
          const bridge = await import("@forge/bridge");
          if (cancelled || seq !== liveSeqRef.current) return;
          bridgeRef.current = bridge;

          const ctx = await getForgeContextWithTimeout(bridge, FORGE_CONTEXT_TIMEOUT_MS);
          if (cancelled || seq !== liveSeqRef.current) return;

          if (!ctx.issueKey && ctx.contentId) {
            setConfluencePageId(ctx.contentId);
            setMode("confluence");
            setLoadingLive(false);
            return;
          }

          setJiraSurface(ctx.surface);
          detectedKey = ctx.issueKey;
          setLiveIssueKey(detectedKey);

          const res = (await bridge.invoke("verifyIssue", {
            issueKey: detectedKey,
          })) as PanelPayload;
          if (!cancelled && seq === liveSeqRef.current) {
            setLiveError(null);
            setErrorMsg(null);
            setPanelData(res);
          }
        } catch (err) {
          if (cancelled || seq !== liveSeqRef.current) return;
          setLiveError(classifyClientError(err));
        } finally {
          if (!cancelled && seq === liveSeqRef.current) setLoadingLive(false);
        }
        return;
      }

      setMode("demo");
      const demoPayload = await buildSeedPayload(seed.scenarios[0]);
      if (!cancelled && seq === liveSeqRef.current) {
        setPanelData(demoPayload);
        setLoadingLive(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshLiveIssue() {
    if (mode !== "forge") return;
    const seq = ++liveSeqRef.current;
    setRefreshing(true);
    setErrorMsg(null);
    setReceiptError(null);
    setLinkError(null);
    setManualCopyText(null);
    setCreatedNotice(null);

    let targetKey = liveIssueKey ?? panelData?.requestedKey;
    try {
      const bridge = bridgeRef.current ?? (await import("@forge/bridge"));
      if (seq !== liveSeqRef.current) return;
      bridgeRef.current = bridge;

      if (!targetKey) {
        const ctx = await getForgeContextWithTimeout(bridge, FORGE_CONTEXT_TIMEOUT_MS);
        if (seq !== liveSeqRef.current) return;
        setJiraSurface(ctx.surface);
        targetKey = ctx.issueKey;
        setLiveIssueKey(targetKey);
      }

      const res = (await bridge.invoke("verifyIssue", {
        issueKey: targetKey,
      })) as PanelPayload;
      if (seq !== liveSeqRef.current) return;
      setLiveError(null);
      const nextStateKey = verificationStateKey(res);
      setPostedStateKey((prev) => (prev && nextStateKey === prev ? prev : null));
      setPanelData(res);
    } catch (err) {
      if (seq !== liveSeqRef.current) return;
      setLiveError(classifyClientError(err));
    } finally {
      if (seq === liveSeqRef.current) setRefreshing(false);
    }
  }

  async function handleCreateLivePolicy(preset: SamplePreset = "finance") {
    const bridge = bridgeRef.current ?? (await import("@forge/bridge"));
    bridgeRef.current = bridge;
    const seq = ++liveSeqRef.current;
    const targetKey = liveIssueKey ?? panelData?.requestedKey;
    const res = (await bridge.invoke("createAndLinkSamplePolicy", {
      issueKey: targetKey,
      preset,
    })) as PanelPayload;
    if (seq === liveSeqRef.current) {
      setLiveError(null);
      setErrorMsg(null);
      setReceiptError(null);
      setLinkError(null);
      const nextStateKey = verificationStateKey(res);
      setPostedStateKey((prev) => (prev && nextStateKey === prev ? prev : null));
      const usedPreset = res.createdPreset ?? preset;
      const inSpace = res.createdSpaceName ? ` in "${res.createdSpaceName}"` : "";
      const nextHint =
        usedPreset === "hr"
          ? "Next: from a second account (strict Maker-Checker rejects reporter self-approvals), comment Approved on this ticket and click Refresh to verify v1, then fix a typo in Confluence."
          : usedPreset === "support"
            ? "Next: from a second account (strict Maker-Checker rejects reporter self-approvals), comment Approved on this ticket and click Refresh to trigger the v1→v2 retired-rule block."
            : "Next: from a second account (strict Maker-Checker rejects reporter self-approvals), comment Approved on this ticket and click Refresh to run the live gate.";
      setCreatedNotice(
        `Created and linked ${usedPreset.toUpperCase()} sample policy${inSpace}. ${nextHint}`,
      );
      setPanelData(res);
    }
  }

  async function handleSearchPolicies(query: string): Promise<PolicySearchHit[]> {
    const bridge = bridgeRef.current ?? (await import("@forge/bridge"));
    bridgeRef.current = bridge;
    return (await bridge.invoke("searchConfluencePolicies", { query })) as PolicySearchHit[];
  }

  async function handleLinkExistingPolicy(hit: PolicySearchHit) {
    const bridge = bridgeRef.current ?? (await import("@forge/bridge"));
    bridgeRef.current = bridge;
    const seq = ++liveSeqRef.current;
    const targetKey = liveIssueKey ?? panelData?.requestedKey;
    const res = (await bridge.invoke("linkExistingPolicy", {
      issueKey: targetKey,
      pageId: hit.id,
      pageTitle: hit.title,
      pageUrl: hit.url,
    })) as PanelPayload;
    if (seq === liveSeqRef.current) {
      setLiveError(null);
      setErrorMsg(null);
      setReceiptError(null);
      setLinkError(null);
      setCreatedNotice(null);
      const nextStateKey = verificationStateKey(res);
      setPostedStateKey((prev) => (prev && nextStateKey === prev ? prev : null));
      setPanelData(res);
    }
  }

  async function handlePostAuditReceipt() {
    if (
      mode !== "forge" ||
      !panelData ||
      panelData.report.fallbackUsed ||
      postingReceipt ||
      receiptPosted
    )
      return;
    setPostingReceipt(true);
    setReceiptError(null);
    setErrorMsg(null);
    const stateKey = verificationStateKey(panelData);
    announce("Posting audit receipt to Jira.");
    try {
      const bridge = bridgeRef.current ?? (await import("@forge/bridge"));
      bridgeRef.current = bridge;
      const res = (await bridge.invoke("postAuditReceipt", {
        issueKey: panelData.requestedKey ?? panelData.report.key,
      })) as { ok: boolean; error?: string };
      if (!res.ok) {
        const msg = toUserError(
          res.error ?? "Failed to post audit receipt",
          "audit_receipt",
        ).message;
        setReceiptError(msg);
        announce(msg, "assertive");
      } else {
        setPostedStateKey(stateKey);
        announce("Audit receipt posted to Jira.");
      }
    } catch (err) {
      const msg = toUserError(err, "audit_receipt").message;
      setReceiptError(msg);
      announce(msg, "assertive");
    } finally {
      setPostingReceipt(false);
    }
  }

  async function selectScenario(scenario: Scenario) {
    if (mode === "forge" && !panelData?.report.fallbackUsed) return;
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopied(false);
    setManualCopyText(null);
    setLinkError(null);
    const seq = ++seedSeqRef.current;
    setSelectedId(scenario.id);
    setSamplesOpen(true);

    const payload = await buildSeedPayload(
      scenario,
      mode === "forge"
        ? {
            requestedKey: panelData?.requestedKey,
            fallbackReason: panelData?.fallbackReason,
            fallbackKind: panelData?.fallbackKind ?? "unlinked_policy",
          }
        : undefined,
    );
    if (seq !== seedSeqRef.current) return;
    setPanelData(payload);
  }

  async function openPolicy(url: string) {
    const validated = validateHttpsUrl(url);
    if (!validated.ok) {
      setLinkError({ message: validated.message, url: validated.url });
      return;
    }
    setLinkError(null);
    if (bridgeRef.current) {
      try {
        await bridgeRef.current.router.open(validated.url);
      } catch {
        setLinkError({
          message: toUserError("router.open failed", "policy_link").message,
          url: validated.url,
        });
      }
      return;
    }
    try {
      const opened = window.open(validated.url, "_blank", "noopener,noreferrer");
      if (!opened) {
        setLinkError({
          message:
            "Your browser blocked opening this policy link. You can open it manually using the URL below.",
          url: validated.url,
        });
      }
    } catch {
      setLinkError({
        message: toUserError("window.open failed", "policy_link").message,
        url: validated.url,
      });
    }
  }

  async function copyBrief() {
    if (!panelData) return;
    const text = formatEscalationBrief(
      {
        title: panelData.scenario.title,
        policyTitle: panelData.scenario.policyTitle,
        requestedKey: panelData.requestedKey,
        fallbackReason: panelData.fallbackReason,
        policyPageUrl: panelData.policyPageUrl,
      },
      panelData.report,
    );
    const ok = await copyTextSafely(text);
    if (!ok) {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      setCopied(false);
      setManualCopyText(text);
      announce("Unable to copy escalation brief to clipboard.", "assertive");
      return;
    }
    setManualCopyText(null);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    setCopied(true);
    announce("Escalation brief copied to clipboard.");
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  }

  if (mode === "confluence" && confluencePageId && bridgeRef.current) {
    return <ConfluencePolicyView pageId={confluencePageId} bridge={bridgeRef.current} />;
  }

  const report = panelData?.report;
  const scenario = panelData?.scenario;
  const verdict: Verdict = report?.verdict ?? "unverified";
  const verdictMeta = VERDICT_META[verdict];
  const isSketchyVerdict = verdict === "stale" || verdict === "unverified";
  const isSketchyStaleness = Boolean(report?.stalenessProof.stale) || verdict === "unverified";
  const isForgeFallback = mode === "forge" && effectiveFallbackKind !== null;
  const activeIssueKey = liveIssueKey ?? panelData?.requestedKey;
  const effectiveFallbackReason =
    liveError?.reason ?? panelData?.fallbackReason ?? "Live verification temporarily unavailable";
  const showRequestedKey = Boolean(
    report && panelData?.requestedKey && panelData.requestedKey !== report.key,
  );
  const currentDigest = report?.stalenessProof.currentDigest ?? "";
  const approvedDigest = report?.stalenessProof.approvedDigest ?? "";
  const primaryCallout = report
    ? pickPrimaryCallout({
        report,
        receiptTampered: panelData?.receiptTampered,
        tamperedReceiptDetail: panelData?.tamperedReceiptDetail,
        tamperedApprovers: panelData?.tamperedApprovers,
        selfApprovalBlocked: panelData?.selfApprovalBlocked,
        selfOverrideSuppressed: panelData?.selfOverrideSuppressed,
      })
    : null;

  const mainSections = report && scenario && (
    <>
      <section
        aria-label="Verification verdict"
        data-tour="verdict"
        className={activeTourTarget === "verdict" ? "is-tour-target" : undefined}
      >
        <SketchyFrame
          enabled={isSketchyVerdict}
          seedKey={report.key}
          tone={verdict === "unverified" ? "unverified" : "stale"}
          className={`sg-verdict sg-vsup-${verdict}`}
        >
          <div className="sg-verdict-head">
            <div>
              {mode === "demo" || report.fallbackUsed ? (
                <>
                  <span className="sg-verdict-tag">{verdictMeta.label}</span>
                  <h2>
                    {report.key}: {scenario.title}
                  </h2>
                </>
              ) : (
                <>
                  <h2 className="sg-verdict-tag">{verdictMeta.label}</h2>
                  <p className="sg-verdict-meta-line">
                    {scenario.approvals.length === 0
                      ? `No approvals yet · Policy v${report.stalenessProof.currentVersion}`
                      : `${scenario.approvals.length} ${scenario.approvals.length === 1 ? "approval" : "approvals"} · Approved v${report.stalenessProof.approvedVersion > 0 ? report.stalenessProof.approvedVersion : "?"} · Current v${report.stalenessProof.currentVersion}`}
                  </p>
                </>
              )}
            </div>
            {(mode === "demo" ||
              report.fallbackUsed ||
              (scenario.approvals.length > 0 &&
                (verdict === "blocked" || verdict === "stale"))) && (
              <div className="sg-before-after">
                <div className="sg-ba-box">
                  <span className="sg-ba-label">Before</span>
                  <strong>{scenario.approvals.length} Approved</strong>
                </div>
                <span className="sg-ba-arrow" aria-hidden="true">
                  →
                </span>
                <div className="sg-ba-box">
                  <span className="sg-ba-label">SignetGate</span>
                  <strong>{verdictMeta.label}</strong>
                </div>
              </div>
            )}
          </div>

          <p className="sg-verdict-copy">{verdictMeta.headline}</p>
          {(mode === "demo" || report.fallbackUsed) && (
            <p className="sg-narrative">{scenario.narrative}</p>
          )}

          {(verdict === "blocked" || verdict === "unverified") &&
            report.difcProof.eligibleGroups.length > 0 && (
              <div
                className={`sg-action-callout ${verdict === "blocked" ? "is-blocked" : "is-stale"}`}
              >
                <strong>Who can approve:</strong>{" "}
                {report.difcProof.eligibleGroups.map(formatGroupDisplay).join(", ")}
              </div>
            )}

          {report.difcProof.unassignedPlus && report.difcProof.unassignedPlus.length > 0 && (
            <div className="sg-action-callout is-blocked">
              <strong>Policy discrepancy:</strong> no override approver set on the policy for{" "}
              {report.difcProof.unassignedPlus.map(formatCapabilityLabel).join(", ")}
            </div>
          )}

          {panelData?.receiptTampered && (
            <div className="sg-action-callout is-blocked">
              <strong>Audit stamp tamper detected:</strong>{" "}
              {panelData.tamperedReceiptDetail ||
                "The Jira Audit Stamp comment no longer matches the app-stored receipt."}
            </div>
          )}

          {panelData?.tamperedApprovers && panelData.tamperedApprovers.length > 0 && (
            <div className="sg-action-callout is-blocked">
              <strong>Post-approval ticket edit detected:</strong> sign-off by{" "}
              {panelData.tamperedApprovers.join(", ")} predates a Jira payload or field edit;
              re-approval is required.
            </div>
          )}

          {panelData?.selfApprovalBlocked && (
            <div className="sg-action-callout is-stale">
              <strong>Maker-Checker separation of duties:</strong> the ticket reporter cannot
              approve their own request — another authorized approver must sign.
            </div>
          )}

          {report.quorumProof && !report.quorumProof.ok && (
            <div className="sg-action-callout is-blocked">
              <strong>Dual-control quorum unmet:</strong> {report.quorumProof.satisfied} of{" "}
              {report.quorumProof.required} independent approvers have signed.
            </div>
          )}

          {panelData?.selfOverrideSuppressed &&
            !panelData.selfApprovalBlocked &&
            report.policyDiffProof.witnesses.some((w) => !w.endorsed) && (
              <div className="sg-action-callout is-stale">
                <strong>Separation of duties:</strong> The ticket reporter cannot endorse their own
                override — another authorized approver must sign.
              </div>
            )}

          {panelData?.orphanedEscalations && panelData.orphanedEscalations.length > 0 && (
            <div className="sg-action-callout is-stale">
              <strong>Policy setup warning:</strong> Override rule{" "}
              {panelData.orphanedEscalations.map(formatCapabilityLabel).join(", ")} has no assigned
              approver group in the Confluence policy.
            </div>
          )}

          {(panelData?.versionsTruncated || panelData?.commentsTruncated) && (
            <div className="sg-action-callout is-stale">
              <strong>Partial history checked:</strong>{" "}
              {[
                panelData.versionsTruncated ? "showing latest 20 policy revisions" : null,
                panelData.commentsTruncated ? "showing latest 200 Jira comments" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              .
            </div>
          )}

          {(panelData?.candidateLinkCount ?? 0) > 1 && !report.fallbackUsed && (
            <div className="sg-action-callout is-stale">
              <strong>Multiple Confluence links ({panelData?.candidateLinkCount}):</strong> verified
              against space <code>{panelData?.policySpaceKey || "linked page"}</code> (first policy
              table wins).
            </div>
          )}

          {report.honeyReport.tripped && (
            <div className="sg-action-callout is-blocked">
              <strong>Retired policy rule cited:</strong>{" "}
              {report.honeyReport.retiredClauseIds.join(", ")} (superseded in policy v
              {report.stalenessProof.currentVersion})
            </div>
          )}

          {report.stalenessProof.stale && (
            <div className="sg-action-callout is-stale">
              <strong>Policy rules changed after sign-off:</strong>{" "}
              {report.stalenessProof.approvedVersion > 0
                ? `approved on v${report.stalenessProof.approvedVersion} → current v${report.stalenessProof.currentVersion}`
                : `approved before loaded history → current v${report.stalenessProof.currentVersion}`}
            </div>
          )}

          {report.stalenessProof.earlyCutoff && (
            <div className="sg-action-callout is-verified">
              <strong>
                Policy v{report.stalenessProof.approvedVersion} → v
                {report.stalenessProof.currentVersion} text edit only:
              </strong>{" "}
              rules unchanged, approval stays valid
            </div>
          )}

          {scenario.approvals.length > 0 && (
            <ul className="sg-approvals" aria-label="Recorded approvals">
              {scenario.approvals.map((a) => {
                const isOutdated =
                  a.policyVersion === 0 || a.policyVersion < report.stalenessProof.currentVersion;
                return (
                  <li
                    key={`${a.approverId ?? a.approver}-${a.policyVersion}-${a.approvedAt}`}
                    className="sg-approval-chip"
                  >
                    {isOutdated ? (
                      <svg className="sg-warn-icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path
                          d="M8 2.2L1.8 13.2h12.4L8 2.2zm0 4.3v3.2m0 1.7v.6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    ) : (
                      <svg className="sg-check-icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path
                          d="M3.5 8.5l3 3 6-6.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                    <span className="sr-only">
                      {isOutdated ? "Outdated approval: " : "Current approval: "}
                    </span>
                    <span>
                      {a.approver} ·{" "}
                      {a.policyVersion > 0
                        ? `Policy v${a.policyVersion}`
                        : "Approved before loaded history"}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {(verdict === "blocked" ||
            verdict === "stale" ||
            (mode === "forge" && !report.fallbackUsed)) && (
            <div className="sg-verdict-actions">
              {(verdict === "blocked" || verdict === "stale") && (
                <button
                  type="button"
                  className="sg-btn sg-btn-primary"
                  onClick={() => void copyBrief()}
                >
                  {copied ? "Copied to clipboard" : "Copy escalation brief"}
                </button>
              )}
              {mode === "forge" && !report.fallbackUsed && (
                <button
                  type="button"
                  className="sg-btn sg-btn-secondary"
                  disabled={postingReceipt || receiptPosted}
                  onClick={() => void handlePostAuditReceipt()}
                >
                  {postingReceipt
                    ? "Posting receipt…"
                    : receiptPosted
                      ? "Audit receipt posted"
                      : "Post audit receipt"}
                </button>
              )}
            </div>
          )}

          {receiptError && (
            <div className="sg-alert sg-alert-row sg-mt-12" role="alert">
              <span>{receiptError}</span>
              <button
                type="button"
                className="sg-btn sg-btn-secondary sg-btn-compact"
                disabled={postingReceipt}
                onClick={() => void handlePostAuditReceipt()}
              >
                Retry
              </button>
            </div>
          )}

          {manualCopyText !== null && (
            <div className="sg-manual-copy-box sg-mt-12" role="alert">
              <div className="sg-manual-copy-head">
                <span>
                  Automatic copying is blocked in this browser frame. Select the escalation brief
                  below and press Ctrl+C / Cmd+C to copy manually.
                </span>
                <button
                  type="button"
                  className="sg-btn sg-btn-secondary sg-btn-compact"
                  onClick={() => setManualCopyText(null)}
                >
                  Dismiss
                </button>
              </div>
              <textarea
                readOnly
                className="sg-manual-copy-textarea"
                aria-label="Escalation brief for manual copy"
                value={manualCopyText}
                rows={6}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
              />
            </div>
          )}
        </SketchyFrame>
      </section>

      <div className="sg-workspace-grid">
        <div
          data-tour="melange"
          className={activeTourTarget === "melange" ? "is-tour-target" : undefined}
        >
          <MelangeFold
            witnesses={report.policyDiffProof.witnesses}
            clauses={scenario.clauses}
            shadowedClauseIds={report.policyDiffProof.shadowedClauseIds}
            policyTitle={scenario.policyTitle}
            payload={scenario.payload}
            policyPageUrl={panelData?.policyPageUrl}
            onOpenAnchor={(url) => void openPolicy(url)}
          />
        </div>

        {panelData?.input && hasSimulator && (
          <div
            data-tour="simulator"
            className={activeTourTarget === "simulator" ? "is-tour-target" : undefined}
          >
            <ScentedCounterfactual
              request={panelData.input.request}
              policy={panelData.input.policy}
              report={report}
              open={simulatorOpen}
              onOpenChange={setSimulatorOpen}
            />
          </div>
        )}
      </div>

      <details
        className={`sg-proof-drawer ${activeTourTarget === "proof" ? "is-tour-target" : ""}`}
        data-tour="proof"
        open={proofOpen}
        onToggle={(e) => setProofOpen(e.currentTarget.open)}
      >
        <summary className="sg-proof-summary">
          <span>
            Verification details &amp; audit trail · Policy v{report.stalenessProof.currentVersion}
          </span>
          <span className="sg-proof-latency">{proofOpen ? "Hide details" : "Show details"}</span>
        </summary>

        <div className="sg-proof-grid">
          <section className="sg-card">
            <h3>Ticket details</h3>
            <dl className="sg-kv sg-kv-payload">
              {Object.entries(scenario.payload).map(([k, v]) => (
                <div key={k} className="sg-kv-payload-item">
                  <dt>{formatFieldLabel(k)}</dt>
                  <dd>{formatScalar(k, v)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="sg-card">
            <h3>Approval authority &amp; retired rules</h3>
            <dl className="sg-kv">
              <dt>Override status</dt>
              <dd>{report.difcProof.ok ? "Valid" : "Override required"}</dd>
              <dt>Missing override approvals</dt>
              <dd>
                {report.difcProof.missingPlus.length > 0
                  ? report.difcProof.missingPlus.map(formatCapabilityLabel).join(", ")
                  : "None"}
              </dd>
              <dt>Missing data-access clearances</dt>
              <dd>
                {report.difcProof.missingMinus.length > 0
                  ? report.difcProof.missingMinus.map(formatCapabilityLabel).join(", ")
                  : "None"}
              </dd>
              <dt>Authorized approver groups</dt>
              <dd>
                {report.difcProof.eligibleGroups.length > 0
                  ? report.difcProof.eligibleGroups.map(formatGroupDisplay).join(", ")
                  : report.difcProof.ok
                    ? "None required"
                    : "No override approver set on the policy"}
              </dd>
              <dt>Retired rule check</dt>
              <dd>
                {report.honeyReport.tripped
                  ? `Flagged: ${report.honeyReport.retiredClauseIds.join(", ")}`
                  : "Clear"}
              </dd>
            </dl>
          </section>

          <SketchyFrame
            enabled={isSketchyStaleness}
            seedKey={`${report.key}:staleness`}
            tone={verdict === "unverified" ? "unverified" : "stale"}
            className="sg-card"
          >
            <h3>Policy version &amp; revision check</h3>
            <dl className="sg-kv">
              <dt>Policy versions</dt>
              <dd>
                {scenario.approvals.length === 0
                  ? `No approvals recorded (Current v${report.stalenessProof.currentVersion})`
                  : report.stalenessProof.approvedVersion > 0
                    ? `Approved v${report.stalenessProof.approvedVersion} → Current v${report.stalenessProof.currentVersion}`
                    : `Approved before loaded history → Current v${report.stalenessProof.currentVersion}`}
              </dd>
              <dt>Rule change status</dt>
              <dd>
                {scenario.approvals.length === 0
                  ? "No approvals recorded"
                  : report.stalenessProof.earlyCutoff
                    ? "Text edit only (rules unchanged)"
                    : report.stalenessProof.stale
                      ? "Outdated (rules changed)"
                      : "Current"}
              </dd>
            </dl>
            {panelData?.versionsTruncated && (
              <p className="sg-subnote">Showing latest 20 policy revisions</p>
            )}
            {panelData?.commentsTruncated && (
              <p className="sg-subnote">Checked latest 200 Jira comments</p>
            )}
          </SketchyFrame>
        </div>

        <details className="sg-tech-provenance">
          <summary className="sg-tech-provenance-summary">
            Technical provenance (SHA-256 digests, latency &amp; raw fields)
          </summary>
          <dl className="sg-kv sg-mt-12">
            <dt>Approved policy digest (SHA-256)</dt>
            <dd>
              <code>{approvedDigest.slice(0, 16) || "n/a"}</code>
            </dd>
            <dt>Current policy digest (SHA-256)</dt>
            <dd>
              <code>{currentDigest.slice(0, 16) || "n/a"}</code>
            </dd>
            <dt>Ticket payload digest (SHA-256)</dt>
            <dd>
              <code>{panelData?.payloadDigest?.slice(0, 16) || "n/a"}</code>
            </dd>
            <dt>Verification latency</dt>
            <dd>
              <code>{report.latencyMs.toFixed(2)} ms</code>
            </dd>
            <dt>Raw ticket fields</dt>
            <dd>
              <code>
                {Object.entries(scenario.payload)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(", ") || "none"}
              </code>
            </dd>
          </dl>
        </details>

        <p className="sg-provenance-line">
          Deterministic rule verification running inside Atlassian Forge with no external data
          transfer.
        </p>
      </details>

      {mode === "demo" && <QuickSetupCard defaultOpen={false} onAnnounce={announce} />}
    </>
  );

  const scenarioTabs = (
    <nav
      className="sg-switcher"
      aria-label={mode === "demo" ? "Demo scenarios" : "Recorded Run reference scenarios"}
    >
      {seed.scenarios.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-pressed={panelData?.scenario.id === s.id}
          className={`sg-tab ${panelData?.scenario.id === s.id ? "is-active" : ""}`}
          onClick={() => void selectScenario(s)}
        >
          <span className="sg-tab-key">{s.id}</span>
          <VerdictIndicator verdict={s.expectedVerdict} srPrefix=", " />
        </button>
      ))}
    </nav>
  );

  const compactContent = report && scenario && (
    <CompactVerdictView
      report={report}
      approvals={scenario.approvals}
      verdictLabel={verdictMeta.label}
      verdictHeadline={verdictMeta.headline}
      primaryCallout={primaryCallout}
      isLiveForge={mode === "forge" && !report.fallbackUsed}
      copied={copied}
      postingReceipt={postingReceipt}
      receiptPosted={receiptPosted}
      onCopyBrief={() => void copyBrief()}
      onPostAuditReceipt={() => void handlePostAuditReceipt()}
    />
  );

  const activeWorkspaceContent = isCompactSurface ? compactContent : mainSections;

  return (
    <div
      className={`sg-shell ${isCompactSurface ? "sg-shell-compact" : ""} ${effectiveTourOpen ? "has-tour-open" : ""}`}
      data-surface={
        mode === "forge" ? (isCompactSurface ? "jira:issueContext" : "jira:issuePanel") : mode
      }
    >
      <header className="sg-topbar">
        <div className="sg-brand">
          <svg className="sg-mark-svg" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 2L4 5.5v6c0 5.1 3.4 9.7 8 11 4.6-1.3 8-5.9 8-11v-6L12 2zm0 5a3 3 0 0 1 1.5 5.6V16h-3v-3.4A3 3 0 0 1 12 7z"
              fill="currentColor"
            />
          </svg>
          <div>
            <h1>SignetGate</h1>
            {mode !== "forge" && (
              <p className="sg-subtitle">Live Confluence policy gate for Jira approvals</p>
            )}
          </div>
        </div>
        <div className="sg-header-actions">
          {!isCompactSurface && !isTransientError && !isAccessOrConsent && (
            <button
              ref={tourTriggerRef}
              type="button"
              className="sg-btn sg-btn-secondary sg-btn-compact"
              onClick={startTour}
              disabled={!panelData}
            >
              Tour
            </button>
          )}
          {report && !isTransientError && !isAccessOrConsent && (
            <span
              className={`sg-status-badge ${report.fallbackUsed ? "is-recorded" : "is-live"}`}
              title={
                showRequestedKey
                  ? `Requested ${panelData?.requestedKey} → ${report.key}${panelData?.fallbackReason ? ` · ${panelData.fallbackReason}` : ""}`
                  : panelData?.fallbackReason
              }
            >
              {report.fallbackUsed
                ? "Recorded Run"
                : `Live · Policy v${report.stalenessProof.currentVersion}`}
            </span>
          )}
          {mode === "forge" && (
            <button
              type="button"
              className="sg-btn sg-btn-secondary sg-btn-compact"
              onClick={() => void refreshLiveIssue()}
              disabled={refreshing || loadingLive}
            >
              {refreshing ? "Checking…" : "Refresh"}
            </button>
          )}
        </div>
      </header>

      {Boolean(report && scenario) && (loadingLive || refreshing) && (
        <div className="sg-loading-bar" role="status" aria-live="polite">
          <span className="sg-loading-dot" aria-hidden="true" />
          <span>Checking Jira issue against linked Confluence policy…</span>
        </div>
      )}

      {errorMsg && !isForgeFallback && (
        <div className="sg-alert" role="alert">
          Notice: {errorMsg}
        </div>
      )}

      {linkError && (
        <div className="sg-alert sg-alert-row" role="alert">
          <div className="sg-alert-body">
            <span>{linkError.message}</span>
            {linkError.url && <code className="sg-link-error-url">{linkError.url}</code>}
          </div>
          <button
            type="button"
            className="sg-btn sg-btn-secondary sg-btn-compact"
            onClick={() => setLinkError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {createdNotice && (
        <div
          className="sg-action-callout is-verified sg-notice-banner"
          role="status"
          aria-live="polite"
        >
          <span>{createdNotice}</span>
          {panelData?.policyPageUrl && (
            <button
              type="button"
              className="sg-link-btn"
              onClick={() => void openPolicy(panelData.policyPageUrl!)}
            >
              Open policy in Confluence ↗
            </button>
          )}
        </div>
      )}

      {mode === "demo" && scenarioTabs}

      <main className="sg-main">
        {isTransientError && (
          <LiveRecoveryBanner
            issueKey={activeIssueKey}
            reason={effectiveFallbackReason}
            retrying={refreshing || loadingLive}
            onRetry={() => void refreshLiveIssue()}
          />
        )}

        {(isUnlinkedPolicy || isAccessOrConsent) && effectiveFallbackKind && (
          <QuickSetupCard
            requestedKey={activeIssueKey}
            fallbackReason={effectiveFallbackReason}
            fallbackKind={effectiveFallbackKind}
            defaultOpen
            isForgeMode
            onCreateLivePolicy={isUnlinkedPolicy ? handleCreateLivePolicy : undefined}
            onSearchPolicies={isUnlinkedPolicy ? handleSearchPolicies : undefined}
            onLinkExistingPolicy={isUnlinkedPolicy ? handleLinkExistingPolicy : undefined}
            onAnnounce={announce}
          />
        )}

        {isTransientError || isAccessOrConsent ? null : report && scenario ? (
          isUnlinkedPolicy ? (
            <details
              className="sg-samples-drawer"
              open={samplesOpen}
              onToggle={(e) => setSamplesOpen(e.currentTarget.open)}
            >
              <summary className="sg-setup-summary">
                <span>Preview 5 interactive sample scenarios</span>
                <span className="sg-readonly-note">Recorded Run</span>
              </summary>
              <div className="sg-mt-12">
                {scenarioTabs}
                <div className="sg-main-stack">{activeWorkspaceContent}</div>
              </div>
            </details>
          ) : (
            activeWorkspaceContent
          )
        ) : (
          <div className="sg-loading" role="status" aria-live="polite">
            Checking Jira issue against linked Confluence policy…
          </div>
        )}
      </main>

      <LiveAnnouncer polite={polite} assertive={assertive} />

      {!tourBlocked && (
        <GuidedTour
          open={effectiveTourOpen}
          steps={activeTourSteps}
          stepIndex={tourStep}
          onStepChange={handleTourStepChange}
          onClose={closeTour}
          returnFocusRef={tourTriggerRef}
        />
      )}
    </div>
  );
}
