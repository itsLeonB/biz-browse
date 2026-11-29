-- Up Migration
ALTER TABLE listings ALTER COLUMN id SET DEFAULT uuidv7();
ALTER TABLE listing_photos ALTER COLUMN id SET DEFAULT uuidv7();

-- Down Migration
ALTER TABLE listing_photos ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE listings ALTER COLUMN id SET DEFAULT gen_random_uuid();
