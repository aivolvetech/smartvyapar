# User role permissions

| Operation | Distributor Admin | Banking User | Order Creation User |
| --- | --- | --- | --- |
| Purchases, masters and inventory adjustments | Yes | Restricted | Restricted |
| Sales order list, preview, draft and confirm | Yes | Restricted | Yes |
| Sales CSV import | Yes | Restricted | Yes |
| Order invoicing, dispatch or cancellation | Yes | Restricted | Restricted |
| Banking accounts, receipts, reconciliation and reversal | Yes | Yes | Restricted |
| Retailer and supplier balances | Yes | Yes | Restricted |
| Cost and unrestricted exports | Yes | Restricted | Restricted |
| Create users, assign roles, deactivate accounts and reset passwords | Yes | Restricted | Restricted |

Demo mode authenticates local users in the main process before business IPC. Administrators can manage users from Settings. Deactivated users cannot sign in, and changes to a user revoke their other sessions. The app records the administrator responsible for account changes without storing passwords in the audit history. The order role sees the shared local order queue. Per-order ownership, configurable permission sets and location or territory assignments remain pending. The standard desktop startup retains the existing access model.
