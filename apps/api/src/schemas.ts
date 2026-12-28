import {
  ARTIFACT_KINDS,
  HUMAN_ACTIONS,
  ISSUE_STATES,
  type IssueAction,
  PRIORITIES,
} from "@baton/core";
import { z } from "zod";

const capabilities = z.array(z.string().min(1).max(50)).max(20);
const criteria = z.array(z.string().min(1).max(500)).max(30);

export const issueFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().max(20_000).optional(),
  priority: z.enum(PRIORITIES).optional(),
  acceptance_criteria: criteria.optional(),
  capabilities: capabilities.optional(),
  state: z.enum(["backlog", "ready"]).optional(),
};

export const newIssue = z.object({ team: z.string().min(1), ...issueFields });

export const issuePatch = z
  .object({
    title: issueFields.title,
    description: z.string().max(20_000),
    priority: z.enum(PRIORITIES),
    acceptance_criteria: criteria,
    capabilities,
  })
  .partial();

export const issueQuery = z.object({
  team: z.string().optional(),
  state: z.enum(ISSUE_STATES).optional(),
});

export const humanAction = z.enum(HUMAN_ACTIONS as [IssueAction, ...IssueAction[]]);

export const actionBody = z
  .object({ comment: z.string().trim().min(1).max(20_000).optional() })
  .default({});

export const commentBody = z.object({ body: z.string().trim().min(1).max(20_000) });

export const claimBody = z.object({
  team: z.string().min(1),
  capabilities: capabilities.optional(),
});

export const contextQuery = z.object({
  budget: z.coerce.number().int().min(200).max(200_000).default(4000),
});

export const leaseToken = z.string().min(1);

export const heartbeatBody = z.object({
  lease_token: leaseToken,
  progress: z.string().max(2000).optional(),
  tokens: z.number().int().min(0).optional(),
  cost_usd: z.number().min(0).optional(),
});

export const runCommentBody = z.object({
  lease_token: leaseToken,
  body: z.string().trim().min(1).max(20_000),
});

export const artifactBody = z.object({
  lease_token: leaseToken,
  kind: z.enum(ARTIFACT_KINDS),
  title: z.string().trim().min(1).max(200),
  url: z.url({ protocol: /^https?$/ }),
});

export const subIssueBody = z.object({ lease_token: leaseToken, ...issueFields });

export const dependencyBody = z.object({ blocked_by_id: z.string().min(1) });

export const runDependencyBody = z.object({ lease_token: leaseToken, ...dependencyBody.shape });

export const submitBody = z.object({
  lease_token: leaseToken,
  summary: z.string().trim().min(1).max(20_000),
});

export const releaseBody = z.object({
  lease_token: leaseToken,
  reason: z.string().trim().min(1).max(2000),
});

export const loginBody = z.object({ email: z.string().min(1), password: z.string().min(1) });

export const newAgent = z.object({
  name: z.string().trim().min(1).max(80),
  capabilities: capabilities.default([]),
});

export const newInvite = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});

export const acceptInvite = z.object({
  token: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8).max(200),
});

export const approvalBody = z.object({
  lease_token: leaseToken,
  question: z.string().trim().min(1).max(2000),
  context: z.string().max(20_000).optional(),
  idempotency_key: z.string().min(1).max(200).optional(),
});

export const decideBody = z.object({
  decision: z.enum(["approved", "rejected"]),
  comment: z.string().trim().min(1).max(20_000).optional(),
});
