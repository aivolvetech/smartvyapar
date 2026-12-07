# Database design

The migration runner applies new SQLite migrations after the original history. Sales orders have their own headers, lines, and lifecycle events. Their uniqueness constraint covers distributor, retailer, and external reference. An order links to at most one posted sales invoice. Existing POS invoices retain their schema and posting responsibilities.

Demo users store individual scrypt salts and password hashes. Sessions are held in Electron main-process memory and keyed to the renderer. The demo profile has its own SQLCipher file and DPAPI key path.

Bank accounts are distributor-scoped. Bank movements are signed integer paise and reference a sales payment, supplier, or original movement. Unique constraints prevent a second reversal and a repeated external bank reference within an account.
