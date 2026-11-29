-- The owner chose to reset old encrypted workspace content while removing the
-- client-side vault. Existing Durable Object rooms are cleared lazily when
-- addressed by the new room implementation because DO storage has no global
-- enumeration API.
DELETE FROM private_progress;
CREATE TABLE retired_room_ids (room_id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO retired_room_ids(room_id) SELECT room_id FROM private_memberships;
DELETE FROM private_memberships;
UPDATE accounts SET public_key=NULL,vault_cipher=NULL,vault_version=0;
ALTER TABLE accounts DROP COLUMN public_key;
ALTER TABLE accounts DROP COLUMN vault_cipher;
ALTER TABLE accounts DROP COLUMN vault_version;
DROP TABLE private_progress;
CREATE TABLE private_progress (
 account_id TEXT NOT NULL,
 item_id TEXT NOT NULL,
 data_json TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(account_id,item_id)
);
