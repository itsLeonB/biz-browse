-- Up Migration
ALTER TABLE listings ADD COLUMN owner_user_id text;
CREATE INDEX listings_owner_user_updated_idx ON listings (owner_user_id, updated_at DESC) WHERE owner_user_id IS NOT NULL;

-- Down Migration
DROP INDEX listings_owner_user_updated_idx;
ALTER TABLE listings DROP COLUMN owner_user_id;
