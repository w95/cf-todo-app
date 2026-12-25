# Competitor research and next feature

Researched 2026-12-22 with Keenable web search. Sources are third-party comparisons and vendor docs, so treat vendor claims as claims.

## Competitors

| Product | How agents get work | Claim semantics | Dependencies / relations |
|---|---|---|---|
| Linear | Delegate an issue to an agent; the human stays assignee. MCP server with about 60 tools. Own cloud coding agent. | Assign or delegate only. A third-party live race found more than one claimant in 10 of 10 rounds. | Relations: blocks, related, duplicate |
| Jira | Assign a work item to Rovo, Claude, Cursor, Copilot. Triggers from automation rules (beta). | Assign only. No documented conditional claim. | Issue links |
| GitHub Issues | Assign to Copilot or other agents. | Assign only. | Tracked-by / sub-issues |
| Beads | CLI and MCP. `bd update --claim`, documented as atomic. | Atomic | Dependency graph and ready queue |
| Task Graph MCP, wood-fired-tasks, BatonDeck, agent-tasks, AgentMesh | MCP task boards for agent fleets | Atomic claim, many with leases and heartbeats | DAG with cycle detection. Ready-set query. Completing a task auto-unblocks dependents. |

## Where Baton already leads

Atomic claims, expiring leases, runs with tokens and cost, and lease-token-fenced writes. The big trackers (Linear, Jira, GitHub) have none of these. The small agent task boards do.

## The gap

Every agent-oriented competitor, and every incumbent, models "B waits for A". Baton's readme advertises a "dependency-aware queue: blocked issues are never handed out", but its own status table lists dependencies as not built, and the code has none. Agents that claim in dependency order is the main thing a shared queue is for. Without it, a human has to sequence work by hand, or two agents build B against an A that does not exist yet.

## Selected feature: issue dependencies with a dependency-aware claim queue

Scope:

1. A `blocked_by` relation between issues, with cycle rejection.
2. `claim_next_issue` and the REST claim skip issues that have an open blocker. A blocker is open until it is Done or Canceled. Canceled counts as resolved, so cancelling never strands dependents.
3. REST and MCP tools to add and remove a dependency. The issue page shows "Blocked by" and "Blocks".
4. Context packs list open blockers.

Why this one, not the others:

- Gate-based approvals and handoffs are already on the v0.2 and v0.3 roadmap and are Baton-specific. Competitors do not set the bar there.
- Webhooks and the Linear importer are integrations. They widen reach but do not fix the coordination core.
- Dependencies close a gap between the readme's promise and the product, and every comparable tool has them.

## Open questions for the owner

- Should Canceled blockers count as resolved? This research recommends yes.
- Should an issue in review block its dependents, or only Done? This research recommends only Done.

## Sources

- https://radial.build/blog/best-issue-tracker-for-coding-agents
- https://radial.build/blog/jira-vs-linear-for-agents
- https://levr.one/blog/linear-vs-jira-for-teams-running-ai-agents
- https://latticerun.com/blog/latticerun-vs-human-first-trackers
- https://sydla.com/blog/jira-alternatives-ai-coding-agents-2026
- https://lobehub.com/mcp/oortonaut-task-graph-mcp
- https://sumitagrawal.dev/blog/batondeck-mcp-native-task-orchestrator
- https://npmjs.com/package/wood-fired-tasks
- https://forkit-mcp.com/blog/task-dependencies-for-agents
