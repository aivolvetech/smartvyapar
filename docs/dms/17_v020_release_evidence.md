# v0.2.0 release evidence

## Checks executed

- Renderer and Electron TypeScript checks, production Vite build, and Electron bundling.
- Windows integration suites for supplier purchases, sales posting and banking, POS pricing and barcode, and multi-UOM stock.
- Commercial note draft, correct debit and credit signs, duplicate posting prevention, reversal reconciliation and unchanged stock movement count.
- Bank-transfer payment accounting within the sales invoice and customer ledger.
- SQLCipher, DPAPI, wrong-key rejection, backup and restore, and plaintext conversion under desktop Electron in an isolated workspace.
- Packaged migration using a copy of the v0.1.2 encrypted demo profile. The seed dashboard remained available.

## Visual capture

The final packaged smoke passed and captured 50 images from the Electron renderer. It covers dashboard, purchase list and form, purchase CSV and posted purchase, sales orders and form, sales CSV, sales invoices and details, POS, stock list and adjustment forms, Banking, payment collection, Accounts and party ledgers, commercial notes, and users. The 23 screens were captured at 1366 × 768 and 1920 × 1080. Dashboard and Sales Invoices also have 800 × 600 and emulated 125% captures. The smoke checked for horizontal document overflow. Native Windows 125% display scaling remains unverified.

[Packaged screenshots and smoke results](evidence/v0.2.0) · [Requirement traceability](15_v020_traceability.md) · [Reconciliation](16_v020_reconciliation.md)

## Installer

The NSIS x64 installer `SmartVyapar-DMS-Demo-0.2.0.exe` is unsigned and is 86,416,567 bytes. Its SHA-256 is `F6A8A4686DF8D70FF64EB1CE0EFFD3FAE6118F260A83B84C77AF381ED1A4509B`. The unpacked packaged application passed workflow and visual smoke checks. The installation wizard was not exercised on this workstation because the existing demo uses the same installation identity and a separate Windows Sandbox executable was unavailable.
