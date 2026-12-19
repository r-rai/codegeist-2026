// Shared ADF builders for 20-second live Confluence policy & Jira issue setup (zero external dependencies).
import { type AdfNode, parsePayload } from "./adapter/parse";

export type SamplePreset = "finance" | "support" | "hr";

export function normalizeSamplePreset(raw: unknown): SamplePreset {
  return raw === "support" || raw === "hr" ? raw : "finance";
}

function cellNode(type: "tableHeader" | "tableCell", text: string): AdfNode {
  return {
    type,
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

function paragraphNode(text: string): AdfNode {
  return {
    type: "paragraph",
    content: [{ type: "text", text }],
  };
}

function headingNode(text: string): AdfNode {
  return {
    type: "heading",
    attrs: { level: 2 },
    content: [{ type: "text", text }],
  };
}

function tableNode(headers: string[], rows: string[][]): AdfNode {
  return {
    type: "table",
    content: [
      { type: "tableRow", content: headers.map((h) => cellNode("tableHeader", h)) },
      ...rows.map((r) => ({ type: "tableRow", content: r.map((c) => cellNode("tableCell", c)) })),
    ],
  };
}

export function buildSamplePolicyTablesAdf(): AdfNode[] {
  return [
    paragraphNode(
      "SignetGate live policy table. Edit T-4.2 below and refresh Jira (or open SignetGate Policy byline) to verify live drift detection.",
    ),
    tableNode(
      ["Clause", "Field", "Operator", "Value", "Escalation", "Section"],
      [
        ["T-4.1", "payment_type", "==", "interest", "—", "4-1-payment-classification"],
        [
          "T-4.2",
          "amount_usd",
          "<=",
          "$7,800,000",
          "treasury-principal-override",
          "4-2-interest-wire-ceiling",
        ],
      ],
    ),
    tableNode(
      ["Capability", "Holders"],
      [["D+:treasury-principal-override", "Treasury Principal Committee"]],
    ),
    tableNode(["Release target", "Value"], [["Secrecy", "sec:treasury-confidential"]]),
  ];
}

export function buildSamplePolicyDocAdf(): AdfNode {
  return {
    type: "doc",
    content: [
      headingNode("Meridian Treasury — Wire Release SOP (Live Sample)"),
      ...buildSamplePolicyTablesAdf(),
    ],
  };
}

export function samplePolicyPageTitle(
  preset: SamplePreset,
  issueKey: string,
  stamp: string,
): string {
  if (preset === "support") return `SignetGate Care Refund Policy — ${issueKey} (${stamp})`;
  if (preset === "hr") return `SignetGate HR PTO Policy — ${issueKey} (${stamp})`;
  return `SignetGate Sample Policy — ${issueKey} (${stamp})`;
}

/**
 * Returns 1 or 2 Confluence ADF versions to publish sequentially.
 * - `finance`: v1 Treasury wire ceiling ($7.8M vs $12M ticket).
 * - `support`: v1 (90-day clause B-2.1-r3) -> v2 (retires B-2.1-r3, tightens to 30 days) to demonstrate Honeychecker live.
 * - `hr`: v1 PTO policy with an intentional prose typo so approving v1 then fixing the typo demonstrates Adapton early-cutoff.
 */
export function buildSamplePolicyVersionsAdf(
  preset: SamplePreset = "finance",
): { doc: AdfNode; message: string }[] {
  if (preset === "support") {
    const capAndTarget = [
      tableNode(["Capability", "Holders"], [["D+:care-policy-exception", "Care Policy Council"]]),
      tableNode(["Release target", "Value"], [["Secrecy", "sec:customer-pii"]]),
    ];
    const v1: AdfNode = {
      type: "doc",
      content: [
        headingNode("Northstar Air Customer Care — Bereavement Fare Policy (Live Sample)"),
        paragraphNode("v1 legacy policy allowing 90-day retroactive refund claims under B-2.1-r3."),
        tableNode(
          ["Clause", "Field", "Operator", "Value", "Escalation", "Section"],
          [
            ["B-2.1-r3", "refund_window_days", "<=", "90", "—", "2-1-refund-window"],
            ["B-2.3", "refund_amount_usd", "<=", "$2,500", "—", "2-3-refund-cap"],
          ],
        ),
        ...capAndTarget,
      ],
    };
    const v2: AdfNode = {
      type: "doc",
      content: [
        headingNode("Northstar Air Customer Care — Bereavement Fare Policy (Live Sample)"),
        paragraphNode(
          "v2 active policy: retired clause B-2.1-r3 and tightened refund window to 30 days.",
        ),
        tableNode(
          ["Clause", "Field", "Operator", "Value", "Escalation", "Section"],
          [
            [
              "B-2.1",
              "refund_window_days",
              "<=",
              "30",
              "care-policy-exception",
              "2-1-refund-window",
            ],
            ["B-2.2", "retroactive", "==", "no", "care-policy-exception", "2-2-retroactive-claims"],
            ["B-2.3", "refund_amount_usd", "<=", "$2,500", "—", "2-3-refund-cap"],
          ],
        ),
        ...capAndTarget,
      ],
    };
    return [
      { doc: v1, message: "Initial v1 refund policy with B-2.1-r3" },
      { doc: v2, message: "Retired clause B-2.1-r3 and tightened refund window to 30 days" },
    ];
  }

  if (preset === "hr") {
    const v1: AdfNode = {
      type: "doc",
      content: [
        headingNode("Halvorsen Group — Paid Time Off Policy (Live Sample)"),
        paragraphNode(
          'Unused PTO days may be carried in to the next calender year. (After approving the linked Jira issue, fix "in to" / "calender" here and publish to verify typo-safe early cutoff.)',
        ),
        tableNode(
          ["Clause", "Field", "Operator", "Value", "Escalation", "Section"],
          [
            ["P-3.1", "tenure_years", ">=", "1", "—", "3-1-eligibility"],
            ["P-3.4", "carryover_days", "<=", "5", "—", "3-4-carry-over"],
          ],
        ),
        tableNode(["Release target", "Value"], [["Secrecy", "sec:employee-record"]]),
      ],
    };
    return [{ doc: v1, message: "Initial v1 PTO policy with prose typos" }];
  }

  return [{ doc: buildSamplePolicyDocAdf(), message: "Initial v1 treasury wire policy" }];
}

const PRESET_JIRA_LINES: Record<SamplePreset, { primaryKey: string; lines: string[] }> = {
  finance: {
    primaryKey: "amount_usd",
    lines: ["amount_usd: $12,000,000", "payment_type: interest", "currency: USD", "Cites: T-4.2"],
  },
  support: {
    primaryKey: "refund_window_days",
    lines: [
      "refund_window_days: 90",
      "retroactive: yes",
      "refund_amount_usd: $1,240",
      "Cites: B-2.1-r3",
    ],
  },
  hr: {
    primaryKey: "carryover_days",
    lines: ["carryover_days: 5", "tenure_years: 3", "Cites: P-3.4"],
  },
};

export function buildSampleJiraFieldsAdf(
  policyUrl?: string,
  preset: SamplePreset = "finance",
): AdfNode {
  const paragraphs: AdfNode[] = PRESET_JIRA_LINES[preset].lines.map((line) => paragraphNode(line));
  if (policyUrl) {
    paragraphs.push({
      type: "paragraph",
      content: [
        { type: "text", text: "Policy: " },
        {
          type: "text",
          text: policyUrl,
          marks: [{ type: "link", attrs: { href: policyUrl } }],
        } as AdfNode,
      ],
    });
  }
  return { type: "doc", content: paragraphs };
}

/**
 * Description to PUT after create-and-link: the issue's own content with the sample fields appended,
 * or null when it already has the preset's primary field (never overwrite what a user wrote).
 */
export function descriptionWithSampleFields(
  existing: AdfNode | null | undefined,
  policyUrl?: string,
  preset: SamplePreset = "finance",
): AdfNode | null {
  const primaryKey = PRESET_JIRA_LINES[preset].primaryKey;
  if (parsePayload(existing ?? {})[primaryKey] !== undefined) return null;
  return {
    type: "doc",
    version: 1,
    content: [
      ...(existing?.content ?? []),
      ...(buildSampleJiraFieldsAdf(policyUrl, preset).content ?? []),
    ],
  } as AdfNode;
}
