-- Up Migration
ALTER TABLE listings ADD COLUMN publication_version bigint NOT NULL DEFAULT 0;
CREATE TABLE listing_revisions (
  listing_id uuid PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  content jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'returned')),
  reason text,
  base_publication_version bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE listing_revision_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  object_key uuid NOT NULL UNIQUE,
  content_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_revision_photos_listing_idx ON listing_revision_photos(listing_id);

-- Down Migration
DROP TABLE listing_revision_photos;
DROP TABLE listing_revisions;
ALTER TABLE listings DROP COLUMN publication_version;
