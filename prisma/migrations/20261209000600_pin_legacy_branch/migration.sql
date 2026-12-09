ALTER TABLE Shop ADD COLUMN legacyBranchId TEXT REFERENCES Branch(id);

UPDATE Shop SET legacyBranchId = (
  SELECT b.id FROM Branch b WHERE b.shopId = Shop.id
  ORDER BY CASE WHEN b.code = 'MAIN' THEN 0 WHEN b.branchType = 'MAIN' THEN 1 ELSE 2 END,
           b.createdAt, b.id
  LIMIT 1
);

CREATE TRIGGER pin_first_company_branch AFTER INSERT ON Branch
WHEN (SELECT legacyBranchId FROM Shop WHERE id = NEW.shopId) IS NULL
BEGIN
  UPDATE Shop SET legacyBranchId = NEW.id WHERE id = NEW.shopId;
END;
