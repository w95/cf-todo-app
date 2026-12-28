export const ISSUE_STATES = [
  "backlog",
  "ready",
  "in_progress",
  "needs_human",
  "in_review",
  "done",
  "canceled",
] as const;
export type IssueState = (typeof ISSUE_STATES)[number];

export const STATE_LABELS: Record<IssueState, string> = {
  backlog: "Backlog",
  ready: "Ready",
  in_progress: "In Progress",
  needs_human: "Needs Human",
  in_review: "In Review",
  done: "Done",
  canceled: "Canceled",
};

/** Linear's ordering: urgent first, "none" last. */
export const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

export type MemberKind = "human" | "agent";

export const RUN_STATUSES = ["active", "submitted", "released", "expired"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const ARTIFACT_KINDS = ["pr", "file", "link", "report"] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/**
 * Every state change is one of these actions. Actions that only the lease holder may take
 * belong to agents; review and triage belong to humans, so an agent can never accept its own work.
 */
export type IssueAction =
  | "triage"
  | "unready"
  | "claim"
  | "release"
  | "expire"
  | "submit"
  | "request_approval"
  | "approve_gate"
  | "reject_gate"
  | "request_changes"
  | "accept"
  | "cancel";

type Transition = { from: readonly IssueState[]; to: IssueState; actor: MemberKind | "system" };

const OPEN_STATES: readonly IssueState[] = [
  "backlog",
  "ready",
  "in_progress",
  "needs_human",
  "in_review",
];

export const TRANSITIONS: Record<IssueAction, Transition> = {
  triage: { from: ["backlog"], to: "ready", actor: "human" },
  unready: { from: ["ready"], to: "backlog", actor: "human" },
  claim: { from: ["ready"], to: "in_progress", actor: "agent" },
  release: { from: ["in_progress"], to: "ready", actor: "agent" },
  expire: { from: ["in_progress"], to: "ready", actor: "system" },
  submit: { from: ["in_progress"], to: "in_review", actor: "agent" },
  request_approval: { from: ["in_progress"], to: "needs_human", actor: "agent" },
  approve_gate: { from: ["needs_human"], to: "in_progress", actor: "human" },
  reject_gate: { from: ["needs_human"], to: "ready", actor: "human" },
  request_changes: { from: ["in_review"], to: "ready", actor: "human" },
  accept: { from: ["in_review"], to: "done", actor: "human" },
  cancel: { from: OPEN_STATES, to: "canceled", actor: "human" },
};

/** Gate decisions go through the gate endpoint, so the gate and the issue always change together. */
const GATE_ACTIONS: readonly IssueAction[] = ["approve_gate", "reject_gate"];

/** Actions a human can take from the web app, in menu order. */
export const HUMAN_ACTIONS = (Object.keys(TRANSITIONS) as IssueAction[]).filter(
  (a) => TRANSITIONS[a].actor === "human" && !GATE_ACTIONS.includes(a),
);

export const ACTION_LABELS: Record<IssueAction, string> = {
  triage: "Move to Ready",
  unready: "Move to Backlog",
  claim: "Claim",
  release: "Release",
  expire: "Expire lease",
  submit: "Submit for review",
  request_approval: "Request approval",
  approve_gate: "Approve",
  reject_gate: "Reject",
  request_changes: "Request changes",
  accept: "Accept",
  cancel: "Cancel issue",
};

export type TransitionResult =
  { ok: true; to: IssueState } | { ok: false; reason: "wrong_state" | "wrong_actor" };

export function transition(
  state: IssueState,
  action: IssueAction,
  actor: MemberKind | "system",
): TransitionResult {
  const t = TRANSITIONS[action];
  if (t.actor !== actor) return { ok: false, reason: "wrong_actor" };
  if (!t.from.includes(state)) return { ok: false, reason: "wrong_state" };
  return { ok: true, to: t.to };
}

export function availableActions(state: IssueState, actor: MemberKind): IssueAction[] {
  return (Object.keys(TRANSITIONS) as IssueAction[]).filter(
    (a) => !GATE_ACTIONS.includes(a) && transition(state, a, actor).ok,
  );
}

/** The action that moves an issue from one state to another, if this actor may take it. */
export function actionBetween(from: IssueState, to: IssueState, actor: MemberKind) {
  return availableActions(from, actor).find((a) => TRANSITIONS[a].to === to);
}

// API response shapes, shared by the API and the web app.

export type LiveEvent = { type: string; issue_id: string | null };

export type Member = { id: string; name: string; kind: MemberKind };

export type IssueSummary = {
  id: string;
  team: string;
  title: string;
  priority: Priority;
  state: IssueState;
  capabilities: string[];
  parent_id: string | null;
  assignee: Member | null;
  lease_expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Run = {
  id: string;
  issue_id: string;
  agent: Member;
  status: RunStatus;
  progress: string;
  summary: string;
  tokens: number;
  cost_usd: number;
  started_at: string;
  ended_at: string | null;
  artifacts: Artifact[];
};

export type Artifact = {
  id: string;
  kind: ArtifactKind;
  title: string;
  url: string;
  created_at: string;
};

export const GATE_STATUSES = ["pending", "approved", "rejected"] as const;
export type GateStatus = (typeof GATE_STATUSES)[number];

/** An agent's request for a human decision before a risky step. */
export type Gate = {
  id: string;
  run_id: string;
  issue_id: string;
  question: string;
  context: string;
  status: GateStatus;
  decided_by: Member | null;
  decided_at: string | null;
  comment: string | null;
  created_at: string;
};

/** A pending gate with the issue it blocks, for the inbox. */
export type InboxGate = Gate & { issue_title: string; agent: Member };

export type Comment = {
  id: string;
  author: Member;
  run_id: string | null;
  body: string;
  created_at: string;
};

export type TimelineEvent = {
  id: number;
  type: string;
  actor: Member | null;
  run_id: string | null;
  data: Record<string, unknown>;
  created_at: string;
};

/** The other end of a dependency: enough to render a link and tell whether it still blocks. */
export type IssueLink = { id: string; title: string; state: IssueState };

export type IssueDetail = IssueSummary & {
  description: string;
  acceptance_criteria: string[];
  created_by: Member;
  comments: Comment[];
  runs: Run[];
  gates: Gate[];
  timeline: TimelineEvent[];
  sub_issues: IssueSummary[];
  blocked_by: IssueLink[];
  blocks: IssueLink[];
};

export type NewIssue = {
  team: string;
  title: string;
  description?: string;
  priority?: Priority;
  acceptance_criteria?: string[];
  capabilities?: string[];
  state?: "backlog" | "ready";
  parent_id?: string;
};

export type IssuePatch = Partial<
  Pick<IssueDetail, "title" | "description" | "priority" | "acceptance_criteria" | "capabilities">
>;

export type Claim = {
  issue: IssueDetail;
  run_id: string;
  lease: { token: string; expires_at: string };
};

export type HumanMember = Member & { email: string; created_at: string };

export type Invite = {
  id: string;
  email: string;
  invited_by: Member;
  expires_at: string;
  created_at: string;
};

/** The token is returned once, when the invite is created. Only its hash is stored. */
export type NewInviteResult = Invite & { token: string };
