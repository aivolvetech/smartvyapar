# v0.2.0 reconciliation evidence

The values below come from the isolated Windows integration runs. The current product retains a single stock pool.

## Inventory

| Scenario | Verified result |
| --- | --- |
| Supplier CSV draft | Physical stock is unchanged. |
| Supplier CSV posting | Two base pieces are added. A repeated upload cannot post the invoice again. |
| Sales order draft and confirmation | Physical stock is unchanged. |
| Order invoicing and dispatch | Posting removes the ordered stock once. Dispatch adds no second stock movement. |
| POS shortage | Posting is rejected and the document remains a draft. |
| Multi-UOM cancellation | The existing reversal restored the tested product to 20 base units. |
| Commercial notes | Posting and reversing either note leaves the inventory movement count unchanged. |

Location migration, transfers, transit, damage segregation from returns and return-ledger reconciliation are pending.

## Financial

| Scenario | Verified result |
| --- | --- |
| Supplier CSV posting | The tested invoice increases payable by ₹295. Duplicate import is rejected. |
| Registered customer credit sale | The tested invoice debits ₹354. |
| Mixed checkout | The tested ₹59 sale records ₹30 paid and ₹29 outstanding. |
| Commercial credit | A ₹12 note decreases customer outstanding by ₹12. Reversal restores the original balance. |
| Commercial debit | A ₹12 note increases customer outstanding by ₹12. Reversal restores the original balance. |
| Manual Banking receipt | The bank movement and invoice allocation reconcile. Over-allocation leaves the ledger unchanged. Reversal restores outstanding. |

Commercial notes post at customer-account level. Invoice allocation, supplier-issued notes, statutory tax notes, POS-to-Banking settlement and advances remain pending.

## GST calculation

The existing test suite verified the intra-state sales discount fixture with ₹16.20 CGST and ₹16.20 SGST, and the inter-state purchase fixture with ₹180 IGST, zero CGST and zero SGST. The purchase CSV preview also calculated GST before posting. These are regression checks for existing supported examples. State Master, unified place-of-supply treatment, UTGST, return GST, statutory credit and debit note GST, and official reporting remain pending.
