# Demo user guide

Install and open **Smart Vyapar Distributor Demo**. The demo package opens its own local database profile by default. For a fresh isolated run, pass `--dms-demo-profile=client-run-01` with a new profile name. Demo files are created under the Windows roaming app-data directory for Smart Vyapar Distributor Demo. DPAPI protects the generated key for the current Windows user.

The workspace launcher seeds and opens a profile on its first launch. Use `scripts\Start-DmsDemo.ps1 -Profile client-run-01` for the unpacked build, or add `-Executable 'C:\path\to\Smart Vyapar Distributor Demo.exe'` after installation.

| Role | Usernames | Demo password |
| --- | --- | --- |
| Distributor Admin | admin1 through admin3 | VyaparDemoAdmin! |
| Banking | banking | VyaparDemoBank! |
| Order Creation | order01 through order25 | VyaparDemoOrder! |

1. Sign in as admin and show Distributor Overview, Products, and inventory. Open Purchases, preview the valid purchase sample, import drafts and post one. Check stock and supplier payable.
2. Create a manual purchase with two products. Compare the draft calculations to the posted invoice totals.
3. Sign in as order01. Import the valid sales sample and confirm an order. Open the invalid and duplicate samples to show validation and duplicate detection.
4. Sign in as admin. Open the confirmed order and post a credit invoice. Compare inventory before and after posting, then dispatch and show stock is unchanged.
5. Open POS Billing and post a sale to a retailer. Review and print the invoice from Sales Invoices.
6. Sign in as banking. Record a partial manual payment against a posted retailer invoice, view its bank movement, then manually reconcile it.
7. Sign in as admin to review reports. Use a new named demo profile to repeat the walkthrough with identical seed fixtures.

Sample files are in the `samples` directory. Template downloads are available in each import wizard.

In v0.2.0, open **Accounts → Ledgers & Outstanding** to review customer receivables and supplier payables. Select an account to inspect the running balance and source references. Administrators can also create and post commercial credit or debit notes. These are account adjustments without GST or stock movement. Reverse a posted note from its action and enter the reason.
