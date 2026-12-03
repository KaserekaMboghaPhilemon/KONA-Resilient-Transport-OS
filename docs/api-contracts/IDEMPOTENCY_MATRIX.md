# Idempotency Matrix

## Confirmed server keys

| Capability | Key | Conflict behavior |
|---|---|---|
| STK checkout | `Idempotency-Key` | Reuse replays intent; changed payload returns conflict |
| Enterprise reserve/settle | `Idempotency-Key` | Stable redemption/settlement replay |
| C2B confirmation | `TransID`/Daraja receipt | Duplicate callback suppressed |
| STK callback | `CheckoutRequestID` + `MpesaReceiptNumber` | Duplicate callback and settlement hook execute once |
| B2C payout | `Idempotency-Key` | Same payout replay; changed payload conflict |
| B2C callback | Originator/Conversation identifiers | Terminal callback state prevents duplicate release |
| Cash debt | `(driver_id, order_id)` unique database constraint | Single debt per trip |
| Sync action | `idempotency_key` SHA/transaction key | `processed_idempotency_keys` suppresses replay |
| Versioned offline action | device ID + device sequence + payload receipt | Replay/gap/conflict detection |

## Offline key derivation

Mobile `queueOfflineTransaction()` derives a 64-character lowercase SHA-256 from canonical `orderId:actionType:sortedPayload`. `INSERT OR IGNORE` prevents duplicate local queue records.

The server canonicalizes offline action replay using `processed_idempotency_keys` and, for ledger envelopes, `ledger_action_receipts` plus `ledger_device_sequences`.
