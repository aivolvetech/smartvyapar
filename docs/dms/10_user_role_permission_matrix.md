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

Demo mode authenticates local users in the main process before business IPC. The order role sees the shared local order queue. Per-order ownership and user administration are pending. The standard desktop startup retains the existing access model.
