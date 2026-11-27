-- Up Migration
ALTER TABLE listings
  ADD COLUMN review_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN review_reason text;

UPDATE listings SET review_status = 'published' WHERE published;

ALTER TABLE listings
  ADD CONSTRAINT listings_review_status_check
  CHECK (review_status IN ('draft', 'pending', 'returned', 'published'));

-- Down Migration
ALTER TABLE listings DROP CONSTRAINT listings_review_status_check;
ALTER TABLE listings DROP COLUMN review_reason, DROP COLUMN review_status;
