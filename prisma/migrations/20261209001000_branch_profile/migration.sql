ALTER TABLE Branch ADD COLUMN profile TEXT CHECK (profile IS NULL OR json_valid(profile));
