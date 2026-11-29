-- Additive: the previous guest pilot remains available for controlled recovery.
CREATE TABLE accounts (
 id TEXT PRIMARY KEY,
 email_index TEXT NOT NULL UNIQUE,
 google_index TEXT UNIQUE,
 profile_cipher TEXT NOT NULL,
 password_cipher TEXT,
 public_key TEXT,
 vault_cipher TEXT,
 vault_version INTEGER NOT NULL DEFAULT 0,
 auth_version INTEGER NOT NULL DEFAULT 1,
 mfa_cipher TEXT,
 mfa_last_step INTEGER NOT NULL DEFAULT -1,
 created_at INTEGER NOT NULL
);
CREATE TABLE account_sessions (
 hash TEXT PRIMARY KEY,
 account_id TEXT NOT NULL REFERENCES accounts(id),
 auth_version INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 authenticated_at INTEGER NOT NULL
);
CREATE INDEX account_sessions_expiry ON account_sessions(expires_at);
CREATE INDEX account_sessions_user ON account_sessions(account_id);
CREATE TABLE oauth_requests (hash TEXT PRIMARY KEY, cipher TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE private_memberships (account_id TEXT NOT NULL, room_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(account_id,room_id));
CREATE TABLE private_progress (account_id TEXT NOT NULL, item_id TEXT NOT NULL, cipher TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, PRIMARY KEY(account_id,item_id));
