CREATE TABLE issue_dependencies (
  issue_id text NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  blocked_by_id text NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, blocked_by_id),
  CHECK (issue_id <> blocked_by_id)
);

CREATE INDEX issue_dependencies_blocked_by ON issue_dependencies (blocked_by_id);
