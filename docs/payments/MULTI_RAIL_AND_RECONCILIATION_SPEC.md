# Multi-Rail Payment and Reconciliation Specification

## Payment rails

The frozen H1/H2 implementation distinguishes:

- `mpesa_stk`
- `mpesa_c2b`
- `enterprise_token`
- `prepaid_mileage`
- `cash`

These rails are not interchangeable with ledger, escrow, or settlement state.

## M-Pesa STK

STK checkout persists a payment intent and provider request identifiers. Intent states are `initiated`, `pending_provider`, `succeeded`, `failed`, `cancelled`, `expired`, and `refunded`.

Callback success/cancel/failure and duplicate replay must be reconciled by CheckoutRequestID and MpesaReceiptNumber. Pending intents use the STK query route.

## M-Pesa C2B Paybill/Till

C2B validation and confirmation resolve `BillRefNumber` to `account_reference`; do not depend on the visible MSISDN. Masked/hashed MSISDN values must not replace the internal account reference.

The confirmed C2B intent remains separate from STK and from a trip escrow/settlement record.

## Timeouts and reconciliation

Provider delay is `pending_provider`/`reconcile_required`, not success or failure. The client may retry reconciliation but must retain the same intent/payment idempotency key. Callback replay must remain safe.

## Enterprise allowance

Enterprise reservation and settlement use separate redemption operations and `Idempotency-Key` headers. Reservation is not settlement.

## Prepaid mileage

Mileage has reservation and usage/settlement phases. Its exact frontend DTO is `[AUDIT_DEPENDENCY]`; freeze only against the verified service signatures after contract review.

## Cash

Cash authorization/completion accrues commission debt and has no M-Pesa provider receipt. Commission debt states are separate: `open`, `partially_settled`, `settled`, `waived`.
