ALTER TABLE DmsUser ADD COLUMN deniedPermissions TEXT CHECK (deniedPermissions IS NULL OR json_valid(deniedPermissions));
ALTER TABLE DmsUser ADD COLUMN managerId TEXT REFERENCES DmsUser(userId);
ALTER TABLE DmsUser ADD COLUMN createdAt TEXT;
ALTER TABLE DmsUser ADD COLUMN updatedAt TEXT;

CREATE TRIGGER set_dms_user_creation_time AFTER INSERT ON DmsUser
BEGIN
  UPDATE DmsUser SET createdAt = CURRENT_TIMESTAMP, updatedAt = CURRENT_TIMESTAMP WHERE username = NEW.username;
END;

CREATE TRIGGER set_dms_user_modification_time
AFTER UPDATE OF role, profile, isActive, passwordHash, defaultBranchId, customRoleId, deniedPermissions, managerId ON DmsUser
BEGIN
  UPDATE DmsUser SET updatedAt = CURRENT_TIMESTAMP WHERE username = NEW.username;
END;
