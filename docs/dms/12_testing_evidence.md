# Testing evidence

Verification used isolated SQLCipher databases. Integration scripts that mock Electron ran under Electron's Node-compatible mode to match the native SQLite ABI. The primary database suite ran under desktop Electron with test paths redirected to a fresh workspace directory.

| Check | Result | Evidence |
| --- | --- | --- |
| Renderer and Electron TypeScript | Passed | `npm run typecheck` |
| Supplier and purchase integration | Passed | Manual and CSV drafts, grouped invalid invoice, duplicate upload, posting, cancellation, GST, inventory, supplier payable and post-purchase selling price |
| Sales and banking integration | Passed | POS checkout, stock shortage and rollback, manual and CSV orders, price mismatch rejection, lifecycle, allocation, duplicate bank reference rollback, reconciliation and reversal |
| Multi-UOM | Passed | Transaction and base quantity, invoice calculations, shortage and reversal |
| Master data bulk import | Passed | Existing parser, validation, duplicate and commit flows |
| Sales history and lifecycle | Passed | Nine history assertions and 49 lifecycle assertions after seeding with the posting suite |
| SQLCipher, DPAPI, backup and restore | Passed | Fresh encrypted DB, wrong-key rejection, encrypted backup, restore and plaintext conversion |
| POS price and barcode regression, v0.1.2 | Passed | The full Phase 6.4 suite confirms inactive and missing customer price warnings, conflict detection, and barcode unit lookup for older records |
| Standalone packaged DMS smoke | Passed on the unpacked Windows package | Default demo startup, live dashboard, purchase CSV preview and posting, sales CSV draft and confirmation, role restrictions, banking ledger and partial allocation |
| Clean demo seed | Passed | Fresh demo profile, non-plaintext database header, DPAPI key file, and seeded dashboard checked |
| Windows installer build | Passed | NSIS x64 installer built, 86,428,128 bytes and unsigned. Interactive installation remains untested. |

The starting POS posting suite failed after changing quantity because the old transaction quantity survived the edit. The final suite passed after the fix. A packaged startup run exposed the purchase price refresh creating overlapping base prices. The feature branch now updates the explicit base-unit price and falls back to legacy unitless prices only when needed. The next packaged run passed.

Run the packaged smoke via `node --experimental-websocket scripts/run-packaged-dms-smoke.js`. Its randomized profile and raw evidence are under `test-data/dms-smoke`. The recorded screenshots are under [evidence](evidence).

The v0.1.1 installer SHA-256 was `980C7C4F1B648EB8C98F0FDE29F831274131B1BB476C7CD7DE8B53C911B33BB6`.

The v0.1.2 purchase integration suite passed direct CSV posting, blocked-invoice handling and duplicate prevention. The sales suite passed cancellation reason enforcement, actor recording and prevention of invoicing for a cancelled order. The multi-UOM suite passed on the updated migrations.

The v0.1.2 packaged smoke passed against a fresh profile. It checked direct purchase CSV posting and duplicate rejection, role restrictions, deactivated login rejection and the E-Invoice coming-soon page. An isolated copy of the v0.1.1 encrypted database also opened successfully with its seeded dashboard records after the two migrations.

The v0.1.2 NSIS x64 installer build passed. The artifact is 86,423,464 bytes and unsigned. Its SHA-256 is `2669848218B10D37D4021137E260461812BC621411C461C8EA7806753D864861`. Interactive installation was not exercised.

- [Administrator dashboard](evidence/01-admin-dashboard.png)
- [Purchase CSV preview](evidence/02-purchase-import-preview.png)
- [Sales CSV preview](evidence/03-sales-import-preview.png)
- [Banking ledger](evidence/04-banking-ledger.png)
- [Posted purchase](evidence/05-posted-purchase.png)

### v0.2.0 multi-branch security verification

- Sales orders apply OWN, TEAM, CUSTOMERS and COMPANY visibility within the authenticated branch. Customer-level finance uses COMPANY or assigned-customer visibility. OWN and TEAM finance requests fail closed because payments and ledger entries do not consistently identify a salesperson.
- Banking applies assigned-customer visibility before account aggregation, movement listing and mutation. Commercial note posting and reversal remain administrator operations. The workbook service and IPC both check export permissions and branch scope, including after the save dialog.
- Migration `20261210000300_bank_movement_integrity` validates new settlements against their financial source and protects posted movement references and amounts. It preserves existing bank rows. The two-branch fixture covers unauthorized reads, reversals, workbook exports, branch changes and session invalidation, and then verifies encrypted restart and restore.
- The installer is deferred. Schemes remain a pending feature.
