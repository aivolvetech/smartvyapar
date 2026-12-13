-- Staged assignment only. Existing authorization remains authoritative until reviewed cutover.
ALTER TABLE DmsUser ADD COLUMN standardRoleId TEXT CHECK (standardRoleId IS NULL OR standardRoleId IN (
  'COMPANY_OWNER','COMPANY_ADMIN','BRANCH_MANAGER_ADMIN','BRANCH_SALES_USER','BRANCH_ACCOUNTING_USER'
));

UPDATE DmsUser SET standardRoleId = CASE
  WHEN role = 'ADMIN' AND json_extract(profile,'$.roleTemplate') = 'COMPANY_OWNER' THEN 'COMPANY_OWNER'
  WHEN role = 'ADMIN' AND COALESCE(json_extract(profile,'$.roleTemplate'),'COMPANY_ADMIN') = 'COMPANY_ADMIN' THEN 'COMPANY_ADMIN'
  WHEN role = 'ORDER_CREATION' AND json_extract(profile,'$.roleTemplate') = 'BRANCH_ADMIN' THEN 'BRANCH_MANAGER_ADMIN'
  WHEN role = 'ORDER_CREATION' AND COALESCE(json_extract(profile,'$.roleTemplate'),'ORDER_CREATION') IN ('SALESPERSON','ORDER_CREATION') THEN 'BRANCH_SALES_USER'
  WHEN role = 'BANKING' AND COALESCE(json_extract(profile,'$.roleTemplate'),'BANKING') IN ('BANKING','ACCOUNTANT') THEN 'BRANCH_ACCOUNTING_USER'
  ELSE NULL END
WHERE customRoleId IS NULL;

-- Changes to legacy identity invalidate the staged assignment; never silently retain stale authority.
CREATE TRIGGER invalidate_standard_role_assignment
AFTER UPDATE OF role, profile, customRoleId ON DmsUser
WHEN OLD.role IS NOT NEW.role OR OLD.profile IS NOT NEW.profile OR OLD.customRoleId IS NOT NEW.customRoleId
BEGIN
  UPDATE DmsUser SET standardRoleId = NULL WHERE userId = NEW.userId;
END;
