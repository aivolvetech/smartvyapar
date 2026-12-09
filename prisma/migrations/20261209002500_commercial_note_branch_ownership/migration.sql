-- Commercial notes retain historical branch ownership until full sales activation.
ALTER TABLE CommercialNote ADD COLUMN branchId TEXT REFERENCES Branch(id);
UPDATE CommercialNote SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=CommercialNote.shopId);
CREATE TEMP TABLE sv_note_branch_validation(n INTEGER CHECK(n=0));
INSERT INTO sv_note_branch_validation SELECT COUNT(*) FROM CommercialNote n LEFT JOIN Branch b ON b.id=n.branchId AND b.shopId=n.shopId WHERE b.id IS NULL;
DROP TABLE sv_note_branch_validation;
CREATE INDEX idx_commercial_note_branch_kind ON CommercialNote(shopId,branchId,kind,createdAt);
CREATE TRIGGER commercial_note_branch_guard BEFORE INSERT ON CommercialNote
WHEN NOT EXISTS(SELECT 1 FROM Branch b JOIN Shop s ON s.id=b.shopId AND s.legacyBranchId=b.id WHERE s.id=NEW.shopId AND b.isActive=1 AND b.id=COALESCE(NEW.branchId,s.legacyBranchId))
BEGIN SELECT RAISE(ABORT,'Commercial note requires the active historical branch'); END;
CREATE TRIGGER commercial_note_branch_stamp AFTER INSERT ON CommercialNote WHEN NEW.branchId IS NULL
BEGIN UPDATE CommercialNote SET branchId=(SELECT legacyBranchId FROM Shop WHERE id=NEW.shopId) WHERE id=NEW.id; END;
CREATE TRIGGER commercial_note_branch_immutable BEFORE UPDATE OF branchId,shopId ON CommercialNote
WHEN NEW.shopId IS NOT OLD.shopId OR NEW.branchId IS NULL OR (OLD.branchId IS NOT NULL AND NEW.branchId IS NOT OLD.branchId)
 OR NOT EXISTS(SELECT 1 FROM Branch b WHERE b.id=NEW.branchId AND b.shopId=NEW.shopId)
BEGIN SELECT RAISE(ABORT,'Commercial note branch cannot be changed'); END;
