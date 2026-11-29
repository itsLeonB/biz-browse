-- Up Migration
CREATE TABLE account_profiles (
  account_id text PRIMARY KEY,
  active_profile text NOT NULL DEFAULT 'buyer',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration
DROP TABLE account_profiles;
