CREATE TABLE teams (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  next_number integer NOT NULL DEFAULT 1
);

CREATE TABLE members (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('human', 'agent')),
  name text NOT NULL,
  email text UNIQUE,
  password_hash text,
  owner_id text REFERENCES members(id),
  capabilities text[] NOT NULL DEFAULT '{}',
  token_hash text UNIQUE,
  token_revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'human' OR owner_id IS NOT NULL)
);

CREATE TABLE issues (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  number integer NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  acceptance_criteria text[] NOT NULL DEFAULT '{}',
  priority text NOT NULL DEFAULT 'none'
    CHECK (priority IN ('urgent', 'high', 'medium', 'low', 'none')),
  state text NOT NULL DEFAULT 'backlog'
    CHECK (state IN ('backlog', 'ready', 'in_progress', 'in_review', 'done', 'canceled')),
  capabilities text[] NOT NULL DEFAULT '{}',
  parent_id text REFERENCES issues(id),
  assignee_id text REFERENCES members(id),
  created_by text NOT NULL REFERENCES members(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, number)
);
CREATE INDEX issues_queue ON issues (team_id, state, created_at);

CREATE TABLE runs (
  id text PRIMARY KEY,
  issue_id text NOT NULL REFERENCES issues(id),
  agent_id text NOT NULL REFERENCES members(id),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'submitted', 'released', 'expired')),
  progress text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  tokens bigint NOT NULL DEFAULT 0,
  cost_usd numeric(12, 4) NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX runs_issue ON runs (issue_id, started_at);

-- One row per issue at most: the primary key is what makes a claim exclusive.
CREATE TABLE leases (
  issue_id text PRIMARY KEY REFERENCES issues(id),
  run_id text NOT NULL UNIQUE REFERENCES runs(id),
  agent_id text NOT NULL REFERENCES members(id),
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX leases_expiry ON leases (expires_at);

CREATE TABLE comments (
  id text PRIMARY KEY,
  issue_id text NOT NULL REFERENCES issues(id),
  author_id text NOT NULL REFERENCES members(id),
  run_id text REFERENCES runs(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE artifacts (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id),
  issue_id text NOT NULL REFERENCES issues(id),
  kind text NOT NULL CHECK (kind IN ('pr', 'file', 'link', 'report')),
  title text NOT NULL,
  url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Append-only: the issue timeline and the audit log both read from here.
CREATE TABLE events (
  id bigserial PRIMARY KEY,
  issue_id text REFERENCES issues(id),
  actor_id text REFERENCES members(id),
  run_id text REFERENCES runs(id),
  type text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_issue ON events (issue_id, id);

CREATE TABLE idempotency_keys (
  member_id text NOT NULL REFERENCES members(id),
  key text NOT NULL,
  request_hash text NOT NULL,
  status_code integer NOT NULL,
  body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, key)
);
