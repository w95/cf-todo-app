CREATE TABLE invites (
  id text PRIMARY KEY,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by text NOT NULL REFERENCES members(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- At most one open invite per email.
CREATE UNIQUE INDEX invites_open_email ON invites (email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
