-- Up Migration
CREATE TABLE account_profiles (
  account_id text PRIMARY KEY,
  active_profile text NOT NULL DEFAULT 'buyer' CHECK (active_profile IN ('buyer', 'seller'))
);

-- Down Migration
DROP TABLE account_profiles;
