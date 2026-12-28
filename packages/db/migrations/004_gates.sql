ALTER TABLE issues DROP CONSTRAINT issues_state_check;
ALTER TABLE issues ADD CONSTRAINT issues_state_check
  CHECK (state IN ('backlog', 'ready', 'in_progress', 'needs_human', 'in_review', 'done', 'canceled'));

-- An agent's request for a human decision. A run can open several gates, one at a time.
CREATE TABLE gates (
  id text PRIMARY KEY,
  run_id text NOT NULL REFERENCES runs(id),
  issue_id text NOT NULL REFERENCES issues(id),
  question text NOT NULL,
  context text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  idempotency_key text,
  decided_by text REFERENCES members(id),
  decided_at timestamptz,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, idempotency_key)
);
CREATE INDEX gates_issue ON gates (issue_id, created_at);
CREATE INDEX gates_pending ON gates (created_at) WHERE status = 'pending';
