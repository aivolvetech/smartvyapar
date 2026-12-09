ALTER TABLE Shop ADD COLUMN companyProfile TEXT CHECK (companyProfile IS NULL OR json_valid(companyProfile));
