-- Up Migration
CREATE TABLE account_saved_searches (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  account_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  criteria jsonb NOT NULL CHECK (jsonb_typeof(criteria) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_saved_searches_account_id_created_at_idx
  ON account_saved_searches (account_id, created_at DESC, id);

-- Down Migration
DROP TABLE account_saved_searches;
