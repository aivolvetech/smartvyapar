ALTER TABLE DmsUser ADD COLUMN userId TEXT;
ALTER TABLE DmsUser ADD COLUMN profile TEXT CHECK (profile IS NULL OR json_valid(profile));
ALTER TABLE DmsUser ADD COLUMN mustChangePassword INTEGER NOT NULL DEFAULT 0 CHECK (mustChangePassword IN (0, 1));
ALTER TABLE DmsUser ADD COLUMN defaultBranchId TEXT REFERENCES Branch(id);

UPDATE DmsUser SET userId = lower(hex(randomblob(16))) WHERE userId IS NULL;
CREATE UNIQUE INDEX ux_dms_user_id ON DmsUser(userId);

CREATE TRIGGER assign_dms_user_id AFTER INSERT ON DmsUser WHEN NEW.userId IS NULL
BEGIN
  UPDATE DmsUser SET userId = lower(hex(randomblob(16))) WHERE username = NEW.username;
END;

CREATE TABLE DmsUserBranch (
  userId TEXT NOT NULL REFERENCES DmsUser(userId),
  branchId TEXT NOT NULL REFERENCES Branch(id),
  PRIMARY KEY (userId, branchId)
);
