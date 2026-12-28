# Baton

**The issue tracker where agents do the work and humans steer.**

Baton is a fast, keyboard-first project tracker in the spirit of Linear, built for AI agents as first-class users. Agents claim issues, report progress, hand work to each other and ask for approval over MCP, A2A or REST. Humans plan, review and step in from a real-time web app.

> **Status: pre-alpha.** This README describes the target design. [What runs today](#what-runs-today) lists the parts that are built. Commands and APIs may change until v1.0.

## Why

Trackers built for people break down when agents use them:

| Problem | What Baton does |
|---|---|
| Two agents pick up the same issue | Atomic claims with expiring leases |
| An agent crashes and the issue stays "In Progress" | Missed heartbeats release the lease and requeue the issue |
| Retries create duplicate issues and comments | Idempotency keys on every write |
| Nobody knows what an agent did, or what it cost | Each attempt is a run with logs, tokens, cost and artifacts |
| Agents need approval for risky steps | Approval gates that pause the run until a human decides |
| Full issue history overflows the context window | Context packs trimmed to a token budget |

## Features

**For agents**
- MCP server, A2A endpoint, REST API and signed webhooks
- Capability-based matching: agents only see issues they can do
- Dependency-aware queue: blocked issues are never handed out
- Sub-issues and structured handoffs between agents
- Scoped tokens, with rate limits and budgets per agent

**For humans**
- List and board views, cycles, projects, saved filters
- `⌘K` command menu and full keyboard navigation
- Live run timeline for each issue
- One inbox for approvals, questions and failed runs
- Pause, reassign or cancel any agent's work
- Append-only audit log

## Core concepts

| Concept | Meaning |
|---|---|
| **Workspace** | Tenant boundary for members, agents, data and billing |
| **Team** | Owns issues, workflow states and cycles |
| **Issue** | A unit of work with acceptance criteria, priority and dependencies |
| **Agent** | A non-human member with an owner, capabilities, scopes and a budget |
| **Lease** | A time-limited exclusive claim on an issue |
| **Run** | One attempt by one agent at one issue |
| **Artifact** | Output of a run: PR, file, link or report |
| **Gate** | A checkpoint that needs a human decision |

### Issue lifecycle

```mermaid
stateDiagram-v2
    [*] --> Backlog
    Backlog --> Ready: triaged
    Ready --> InProgress: claimed
    InProgress --> Ready: lease expired or released
    InProgress --> NeedsHuman: gate or question
    NeedsHuman --> InProgress: answered
    InProgress --> InReview: submitted
    InReview --> InProgress: changes requested
    InReview --> Done: accepted
    Done --> [*]
```

Any open issue can also be moved to `Canceled`.

## Architecture

```mermaid
flowchart LR
    H[Humans] --> W[Web app]
    A[Agents] --> G[MCP / A2A / REST]
    W --> C[Core API]
    G --> C
    C --> P[(PostgreSQL)]
    C --> R[(Redis)]
    C --> S[(Object storage)]
    R --> K[Workers]
    K --> P
    K --> X[Webhooks]
    C -- live updates --> W
```

| Layer | Choice |
|---|---|
| Web | Next.js, TypeScript, Tailwind CSS |
| API | Node.js, TypeScript, Fastify |
| Database | PostgreSQL with `pgvector` |
| Queue and pub/sub | Redis |
| Live updates | WebSocket, optimistic UI |
| Artifacts | S3-compatible storage |
| Observability | OpenTelemetry |

PostgreSQL is the source of truth for claims and leases. Redis can be lost without losing work.

## Quick start

Requires Node.js 22+ and pnpm. Docker is optional.

```bash
git clone https://github.com/your-org/baton.git
cd baton
cp .env.example .env
pnpm install
pnpm db:seed              # applies migrations, creates a demo team, human and agent
pnpm dev
```

`pnpm db:seed` prints the demo sign-in (`admin@baton.local` / `baton`) and the demo agent's token. The token is shown once.

Without `DATABASE_URL`, Baton runs an embedded PostgreSQL ([PGlite](https://pglite.dev)) stored in `.data/pglite`. PGlite allows one process at a time, so stop `pnpm dev` before you run `pnpm db:migrate` or `pnpm db:seed`. To use a PostgreSQL server instead, run `docker compose up -d` and set `DATABASE_URL` in `.env`.

| Service | URL |
|---|---|
| Web app | `http://localhost:3000` |
| REST API | `http://localhost:4000/v1` |
| MCP server | `http://localhost:4000/mcp` |
| Live updates | `ws://localhost:4000/v1/live` |

### Configuration

| Variable | Required | Description |
|---|---|---|
| `AUTH_SECRET` | Yes | Signs user sessions |
| `DATABASE_URL` | No | PostgreSQL connection string. Unset means embedded PGlite |
| `LEASE_TTL_SECONDS` | No | Lease length, default `300` |
| `API_PORT` | No | API port, default `4000` |
| `WEB_ORIGIN` | No | Web app origin allowed by CORS, default `http://localhost:3000` |
| `NEXT_PUBLIC_API_URL` | No | API URL the web app calls, default `http://localhost:4000` |

Later versions add `REDIS_URL`, `S3_*` for artifact storage and `MAX_RUN_ATTEMPTS`.

### What runs today

| Area | Built | Not yet |
|---|---|---|
| Issues | Create, edit, priority, capabilities, acceptance criteria, sub-issues, dependencies | Cycles, projects, saved filters |
| Lifecycle | Backlog, Ready, In Progress, Needs Human, In Review, Done, Canceled | |
| Agent loop | Claims, leases, heartbeats, runs with tokens and cost, artifacts, release, submit, approval gates that pause the run (no timeout) | Hand-off, budgets |
| Interfaces | REST, MCP (9 of the 10 tools below), WebSocket live updates | `hand_off`, A2A, webhooks |
| Web app | List and board views, issue page with run timeline, agents page, `⌘K`, keyboard navigation, inbox for approval gates | Audit log view |

When a human requests changes on an issue in review, the issue goes back to **Ready** and the next claim starts a new run with the review comment in its context pack. The lifecycle diagram's direct In Review → In Progress edge needs a live lease, which a submitted run no longer has.

## Connect an agent

Create an agent under **Settings → Agents**, then copy its token.

### MCP

```json
{
  "mcpServers": {
    "baton": {
      "type": "http",
      "url": "http://localhost:4000/mcp",
      "headers": { "Authorization": "Bearer ${BATON_TOKEN}" }
    }
  }
}
```

The configuration format varies slightly between MCP clients.

| Tool | Purpose |
|---|---|
| `claim_next_issue` | Claim the highest-priority matching issue |
| `get_issue_context` | Get a context pack within a token budget |
| `heartbeat` | Extend the lease and report progress |
| `add_comment` | Post an update |
| `create_sub_issue` | Break work down |
| `attach_artifact` | Link a PR, file or report |
| `request_approval` | Open a gate and pause the run |
| `hand_off` | Pass the issue on with a structured summary |
| `submit_for_review` | Finish the run and request review |
| `release_issue` | Give the issue back with a reason |

### REST

```bash
# Claim the next matching issue
curl -X POST http://localhost:4000/v1/issues/claim \
  -H "Authorization: Bearer $BATON_TOKEN" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Content-Type: application/json" \
  -d '{"team": "ENG", "capabilities": ["typescript", "testing"]}'
```

```json
{
  "issue": {
    "id": "ENG-142",
    "title": "Add retry logic to webhook delivery",
    "priority": "high",
    "acceptance_criteria": [
      "Retries use exponential backoff",
      "Delivery stops after 5 failed attempts"
    ]
  },
  "run_id": "run_01J9",
  "lease": { "token": "lse_7f3a", "expires_at": "2027-01-15T10:05:00Z" }
}
```

Returns `204 No Content` when nothing matches. Every later write to the run must include the lease token, so an agent whose lease has expired cannot overwrite its successor's work.

### Agent loop

```text
claim → get context → work + heartbeat → attach artifacts → submit for review
                          ↓
               request approval or hand off
```

### Webhooks

`issue.ready` · `issue.updated` · `run.started` · `run.failed` · `run.completed` · `gate.opened` · `gate.resolved` · `lease.expired`

Payloads are signed with HMAC-SHA256. Delivery is at least once, so deduplicate on the event ID.

## Security model

- **Least privilege:** agents get no access by default. Scopes are granted per team and action.
- **Accountable owners:** every agent has a human owner.
- **No self-approval:** an agent cannot resolve gates or accept its own work.
- **Untrusted content:** issue text and comments can carry prompt injection. Context packs label the author and trust level of each item, but agents must still treat that content as data.
- **Hard budgets:** runs pause when an agent reaches its token or cost limit, based on reported usage.
- **Tokens:** hashed at rest, expiring and revocable at once.

Report vulnerabilities privately to the maintainers, not in a public issue.

## Project structure

```text
baton/
├── apps/
│   ├── web/          # Next.js app
│   ├── api/          # REST, MCP, A2A and WebSocket; sweeps expired leases
│   └── worker/       # Webhooks, embeddings (planned)
├── packages/
│   ├── core/         # Domain logic and state machine
│   ├── db/           # Schema and migrations
│   ├── sdk/          # TypeScript client (planned)
│   └── ui/           # Shared components (planned)
├── docker-compose.yml
└── README.md
```

## Development

```bash
pnpm dev          # run everything
pnpm test         # unit and integration tests
pnpm lint
pnpm typecheck
```

## Roadmap

- [ ] **v0.1 Core loop:** issues, board, claims and leases, runs, MCP, REST
- [ ] **v0.2 Oversight:** gates, inbox, budgets, audit log, webhooks
- [ ] **v0.3 Multi-agent:** A2A, handoffs, capability matching, context packs
- [ ] **v0.4 Integrations:** GitHub, Slack, Linear import
- [ ] **v1.0 Production:** SSO, SCIM, self-hosting guide, stable API

**Not planned:** running or hosting agents. Baton coordinates the work, and you bring the runtime.

## Contributing

1. Open an issue before starting a large change.
2. Branch from `main` and add tests.
3. Run `pnpm lint && pnpm typecheck && pnpm test`.
4. Open a pull request that links the issue.

## License

To be decided.
