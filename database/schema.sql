-- The application also bootstraps these application-owned tables on first live use.
CREATE TABLE IF NOT EXISTS ns_runs (id text PRIMARY KEY, owner_hash text NOT NULL, share_hash text NOT NULL, data jsonb NOT NULL, sandbox_id text, sandbox_url text, expires_at timestamptz NOT NULL, workflow_id text);
CREATE TABLE IF NOT EXISTS ns_quota (id text PRIMARY KEY, day date NOT NULL DEFAULT CURRENT_DATE, used integer NOT NULL DEFAULT 0, active_run text, active_until timestamptz);
INSERT INTO ns_quota (id) VALUES ('global') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ns_branches (id text PRIMARY KEY, run_id text NOT NULL REFERENCES ns_runs(id), token_hash text NOT NULL, data jsonb NOT NULL, requests integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS ns_charges (id text PRIMARY KEY, branch_id text NOT NULL REFERENCES ns_branches(id), idem_key text NOT NULL, tenant text NOT NULL, order_id text NOT NULL, amount integer NOT NULL, UNIQUE(branch_id, idem_key));
CREATE TABLE IF NOT EXISTS ns_deliveries (branch_id text NOT NULL REFERENCES ns_branches(id), operation text NOT NULL, calls integer NOT NULL DEFAULT 1, PRIMARY KEY(branch_id, operation));
CREATE TABLE IF NOT EXISTS ns_operations (run_id text NOT NULL REFERENCES ns_runs(id), operation text NOT NULL, result jsonb, PRIMARY KEY(run_id, operation));
