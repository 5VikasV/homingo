/** Application-owned tables; no external account is modified until a request uses its configured database. */
export const ACCESS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS ns_auth_users (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false, image text,
  created_at timestamptz NOT NULL DEFAULT NOW(), updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ns_auth_sessions (
  id text PRIMARY KEY, token text NOT NULL UNIQUE, user_id text NOT NULL REFERENCES ns_auth_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, ip_address text, user_agent text,
  created_at timestamptz NOT NULL DEFAULT NOW(), updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ns_auth_sessions_user ON ns_auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS ns_auth_accounts (
  id text PRIMARY KEY, account_id text NOT NULL, provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES ns_auth_users(id) ON DELETE CASCADE,
  access_token text, refresh_token text, id_token text,
  access_token_expires_at timestamptz, refresh_token_expires_at timestamptz,
  scope text, password text,
  created_at timestamptz NOT NULL DEFAULT NOW(), updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE(provider_id, account_id)
);
CREATE INDEX IF NOT EXISTS ns_auth_accounts_user ON ns_auth_accounts(user_id);
CREATE TABLE IF NOT EXISTS ns_auth_verifications (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(), updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ns_auth_verifications_identifier ON ns_auth_verifications(identifier);
CREATE TABLE IF NOT EXISTS ns_access_invites (
  id text PRIMARY KEY, code_hash text NOT NULL UNIQUE, email_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(), expires_at timestamptz NOT NULL,
  used_at timestamptz, used_by text REFERENCES ns_auth_users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS ns_ai_members (
  user_id text PRIMARY KEY REFERENCES ns_auth_users(id) ON DELETE CASCADE,
  invitation_id text NOT NULL REFERENCES ns_access_invites(id),
  approved_at timestamptz NOT NULL DEFAULT NOW(), active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS ns_access_locks (id text PRIMARY KEY);
INSERT INTO ns_access_locks(id) VALUES ('budget') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ns_access_reservations (
  id text PRIMARY KEY, user_id text NOT NULL, resource text NOT NULL CHECK (resource IN ('ai','connected','sandbox')),
  request_key text NOT NULL, run_id text, day date NOT NULL,
  status text NOT NULL CHECK (status IN ('active','completed','failed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT NOW(), expires_at timestamptz NOT NULL, finished_at timestamptz, result jsonb,
  UNIQUE(user_id, resource, request_key, day)
);
CREATE INDEX IF NOT EXISTS ns_access_reservations_day_resource ON ns_access_reservations(day, resource);
CREATE INDEX IF NOT EXISTS ns_access_reservations_user_active ON ns_access_reservations(user_id, status, expires_at);
CREATE TABLE IF NOT EXISTS ns_access_charges (
  reservation_id text NOT NULL REFERENCES ns_access_reservations(id),
  user_id text NOT NULL, resource text NOT NULL CHECK (resource IN ('ai','connected','sandbox')),
  day date NOT NULL, PRIMARY KEY(reservation_id, resource)
);
CREATE INDEX IF NOT EXISTS ns_access_charges_day_resource ON ns_access_charges(day,resource,user_id);
CREATE TABLE IF NOT EXISTS ns_run_owners (
  run_id text PRIMARY KEY, user_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('ai','connected','legacy')),
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ns_run_owners_user ON ns_run_owners(user_id,kind);
`;
