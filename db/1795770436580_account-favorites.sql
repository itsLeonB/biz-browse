-- Up Migration
CREATE TABLE account_favorites (
  account_id text NOT NULL,
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, listing_id)
);
CREATE INDEX account_favorites_listing_id_idx ON account_favorites (listing_id);

-- Down Migration
DROP TABLE account_favorites;
