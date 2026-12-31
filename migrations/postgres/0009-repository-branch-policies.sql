CREATE TABLE repository_branch_policy_versions (
  repository_id text NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  policies jsonb NOT NULL CHECK (jsonb_typeof(policies) = 'array'),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (repository_id, version)
);
