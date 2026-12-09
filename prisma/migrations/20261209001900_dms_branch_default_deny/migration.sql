-- Backfill explicit Main Branch assignment for existing legacy non-admin users
-- so upgrading preserves existing access while new restricted users default-deny.
INSERT OR IGNORE INTO DmsUserBranch (userId, branchId)
SELECT u.userId, s.legacyBranchId
FROM DmsUser u
JOIN Shop s ON s.legacyBranchId IS NOT NULL
WHERE u.role != 'ADMIN'
  AND NOT EXISTS (
    SELECT 1 FROM DmsUserBranch b WHERE b.userId = u.userId
  );
