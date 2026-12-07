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
| POS price fallback warning suite | Failed on both main and the feature branch | The inactive customer price book correctly falls back to the shop price, but the expected warning is absent |
| Standalone packaged DMS smoke | Passed on the unpacked Windows package | Default demo startup, live dashboard, purchase CSV preview and posting, sales CSV draft and confirmation, role restrictions, banking ledger and partial allocation |
| Clean demo seed | Passed | Fresh demo profile, non-plaintext database header, DPAPI key file, and seeded dashboard checked |
| Windows installer build | Passed | NSIS x64 installer built, 86,428,128 bytes and unsigned. Interactive installation remains untested. |

The starting POS posting suite failed after changing quantity because the old transaction quantity survived the edit. The final suite passed after the fix. A packaged startup run exposed the purchase price refresh creating overlapping base prices. The feature branch now updates the explicit base-unit price and falls back to legacy unitless prices only when needed. The next packaged run passed.

Run the packaged smoke via `node --experimental-websocket scripts/run-packaged-dms-smoke.js`. Its randomized profile and raw evidence are under `test-data/dms-smoke`. The recorded screenshots are under [evidence](evidence).

Installer SHA-256 is `980C7C4F1B648EB8C98F0FDE29F831274131B1BB476C7CD7DE8B53C911B33BB6`.

- [Administrator dashboard](evidence/01-admin-dashboard.png)
- [Purchase CSV preview](evidence/02-purchase-import-preview.png)
- [Sales CSV preview](evidence/03-sales-import-preview.png)
- [Banking ledger](evidence/04-banking-ledger.png)
- [Posted purchase](evidence/05-posted-purchase.png)
