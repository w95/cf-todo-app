import type { IssueState, Priority } from "@baton/core";
import { type Db, hashPassword, hashToken, newToken } from "./index.ts";

const DEMO_ISSUES: Array<{
  title: string;
  priority: Priority;
  state: IssueState;
  capabilities: string[];
  description: string;
  criteria: string[];
}> = [
  {
    title: "Add retry logic to webhook delivery",
    priority: "high",
    state: "ready",
    capabilities: ["typescript"],
    description: "Webhook delivery gives up after the first failure. Retry transient errors.",
    criteria: ["Retries use exponential backoff", "Delivery stops after 5 failed attempts"],
  },
  {
    title: "Fix flaky lease-expiry test",
    priority: "urgent",
    state: "ready",
    capabilities: ["typescript", "testing"],
    description: "The expiry test depends on wall-clock time and fails on slow CI runners.",
    criteria: ["Test uses an injected clock", "Test passes 100 runs in a row"],
  },
  {
    title: "Document the MCP tool list",
    priority: "medium",
    state: "ready",
    capabilities: ["docs"],
    description: "Write a reference page for every MCP tool with one example each.",
    criteria: ["Every tool has a description and an example"],
  },
  {
    title: "Rate limits per agent token",
    priority: "medium",
    state: "backlog",
    capabilities: ["typescript"],
    description: "Throttle each agent token to a configurable number of requests per minute.",
    criteria: ["Limit is configurable per agent", "Excess requests get 429 with Retry-After"],
  },
  {
    title: "Dark mode for the board view",
    priority: "low",
    state: "backlog",
    capabilities: ["frontend"],
    description: "",
    criteria: [],
  },
  {
    title: "Export issues as CSV",
    priority: "none",
    state: "backlog",
    capabilities: [],
    description: "",
    criteria: [],
  },
];

export type SeedResult = { email: string; password: string; agentToken: string };

/** Creates a demo team, one human, one agent and a few issues. Does nothing if they exist. */
export async function seed(db: Db): Promise<SeedResult | null> {
  const email = "admin@baton.local";
  const password = "baton";
  const agentToken = newToken("bat");
  return db.tx(async (sql) => {
    const existing = await sql.query("SELECT 1 FROM teams WHERE key = 'ENG'");
    if (existing.length) return null;
    await sql.query("INSERT INTO teams (id, key, name) VALUES ('team_eng', 'ENG', 'Engineering')");
    await sql.query(
      "INSERT INTO members (id, kind, name, email, password_hash) VALUES ('mem_admin', 'human', 'Ada Admin', $1, $2)",
      [email, hashPassword(password)],
    );
    await sql.query(
      `INSERT INTO members (id, kind, name, owner_id, capabilities, token_hash)
       VALUES ('mem_builder', 'agent', 'builder-1', 'mem_admin', $1, $2)`,
      [["typescript", "testing"], hashToken(agentToken)],
    );
    for (const [i, issue] of DEMO_ISSUES.entries()) {
      const number = i + 1;
      await sql.query(
        `INSERT INTO issues (id, team_id, number, title, description, acceptance_criteria, priority, state, capabilities, created_by)
         VALUES ($1, 'team_eng', $2, $3, $4, $5, $6, $7, $8, 'mem_admin')`,
        [
          `ENG-${number}`,
          number,
          issue.title,
          issue.description,
          issue.criteria,
          issue.priority,
          issue.state,
          issue.capabilities,
        ],
      );
      await sql.query(
        "INSERT INTO events (issue_id, actor_id, type, data) VALUES ($1, 'mem_admin', 'issue.created', '{}')",
        [`ENG-${number}`],
      );
    }
    await sql.query("UPDATE teams SET next_number = $1 WHERE id = 'team_eng'", [
      DEMO_ISSUES.length + 1,
    ]);
    return { email, password, agentToken };
  });
}
