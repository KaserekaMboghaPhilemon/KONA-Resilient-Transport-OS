# KONA API Endpoint Registry

This registry reflects code inspected in `src/routes`, `src/index.ts`, and route tests. Fields not confirmed in code are tagged `[AUDIT_DEPENDENCY]`.

## Accounts and guest sessions

| Slice | Feature | Method | Route | Auth/Role | Request DTO | Response DTO | Idempotency | Offline | Test |
|---|---|---|---|---|---|---|---|---|---|
| C | Create guest session | POST | `/api/v1/accounts/guest-sessions` | Public | `device_id`, optional `phone_e164`, `preferred_locale` | `{status, guest_session, access_token}` | None confirmed | online_only | `src/routes/__tests__/accounts.test.ts` |
| C | Read guest session | GET | `/api/v1/accounts/guest-sessions/:guestSessionId` | guest/owner, admin, operator | Path UUID | `{status, guest_session}` | None | cache | `accounts.test.ts` |
| C | Convert guest | POST | `/api/v1/accounts/guest-sessions/:guestSessionId/convert` | client; client ID must match | `client_id` | `{status, guest_session}` | `[AUDIT_DEPENDENCY]` | reconcile_required | `accounts.test.ts` |
| C | Read profile | GET | `/api/v1/accounts/profiles/me` | client, driver, admin, operator | None | `{status, profile}` | None | cache | `accounts.test.ts` |
| C | Upsert profile | PUT | `/api/v1/accounts/profiles/me` | client, driver, admin, operator | `preferred_locale?`, `dialect_tag?`, `verification_status?`, `metadata_json?` | `{status, profile}` | `[AUDIT_DEPENDENCY]` | queue | `accounts.test.ts` |
| E | Organization | POST | `/api/v1/accounts/organizations` | admin, operator | `name`, `org_type`, `contact_phone_e164`, optional contact/default currency | `{status, organization}` | `[AUDIT_DEPENDENCY]` | online_only | `enterpriseContracts.test.ts` |
| E | Contract | POST | `/api/v1/accounts/organizations/:orgId/contracts` | admin, operator | `contract_code`, `allowance_unit`, `total_quota`, `allowed_vehicle_tiers`, optional quota/status/dates | `{status, contract}` | `[AUDIT_DEPENDENCY]` | reconcile_required | `enterpriseContracts.test.ts` |
| E | Organization member | POST | `/api/v1/accounts/organizations/:orgId/members` | admin, operator | `subject_id`, `subject_role`, `org_role`, optional badge/status | `{status, member}` | `[AUDIT_DEPENDENCY]` | queue | `enterpriseContracts.test.ts` |
| E | Issue worker token | POST | `/api/v1/accounts/organizations/:orgId/tokens` | admin, operator | `contract_id`, optional membership/quota/tiers, expiry | `{status, ...token result}` | `[AUDIT_DEPENDENCY]` | online_only | `enterpriseContracts.test.ts` |
| E | Reserve allowance | POST | `/api/v1/accounts/organizations/tokens/reserve` | client, guest; `Idempotency-Key` required | `access_token`, `order_id`, `requested_units`, `vehicle_tier` | `{status, redemption}` | `Idempotency-Key` | reconcile_required | `enterpriseContracts.test.ts` |
| E | Settle allowance | POST | `/api/v1/accounts/organizations/tokens/settle` | driver, admin, operator; `Idempotency-Key` required | `settled_units` | `{status, redemption}` | `Idempotency-Key` | reconcile_required | `enterpriseContracts.test.ts` |

## i18n

| Slice | Feature | Method | Route | Auth/Role | Request/Response | Idempotency | Offline | Test |
|---|---|---|---|---|---|---|---|---|
| G | Language search | GET | `/api/v1/i18n/languages?q=&country=&category=` | Public | 200 `{status,total,languages}` | None | cache | `i18n.test.ts` |
| G | UI bundle | GET | `/api/v1/i18n/bundle?locale=` | Public | 200 `{status,locale,version,strings}`; ETag/5-minute Cache-Control | None | cache | `i18n.test.ts` |
| G | Translation | POST | `/api/v1/i18n/translate` | client, driver, guest, admin, operator | Body `target_locale`, optional `source_locale`, plus `text` or `items`; 200 `{status,results}` | `[AUDIT_DEPENDENCY]` | reconcile_required | `i18n.test.ts` |

## Payments

| Slice | Feature | Method | Route | Auth/Role | Request/Response | Idempotency | Offline | Test |
|---|---|---|---|---|---|---|---|---|
| H1 | STK checkout | POST | `/api/v1/payments/checkout/stk` | client, driver, guest, admin, operator; `Idempotency-Key` | `purpose`, `payer_phone_e164`, `amount_minor`, optional `order_id/currency` -> 201 `{status,intent}` | `Idempotency-Key` | online_only | `payments.test.ts` |
| H1 | Intent read | GET | `/api/v1/payments/intents/:intentId` | Owner, admin, operator | 200 `{status,intent}`; unrelated 404 | None | reconcile_required | `payments.test.ts` |
| H1 | Intent reconcile | POST | `/api/v1/payments/intents/:intentId/reconcile` | Owner/admin/operator route roles | 200 `{status,intent}` | `[AUDIT_DEPENDENCY]` | reconcile_required | `payments.test.ts` |
| H1 | STK webhook | POST | `/api/v1/payments/callbacks/stk` | Public; secret header/query or allowlist | STK callback JSON -> Daraja `{ResultCode:0,ResultDesc:"Accepted"}` | CheckoutRequestID/MpesaReceiptNumber | online_only | `payments.test.ts` |
| H1 | C2B validation | POST | `/api/v1/payments/callbacks/c2b/validate` | Public; secret/allowlist | C2B payload -> Daraja validation result | TransID | online_only | `payments.test.ts` |
| H1 | C2B confirm | POST | `/api/v1/payments/callbacks/c2b/confirm` | Public; secret/allowlist | C2B payload -> Daraja confirmation result | TransID | online_only | `payments.test.ts` |
| H2 | Refund | POST | `/api/v1/payments/intents/:intentId/refund` | admin, operator | 200 `{status,intent}` | `[AUDIT_DEPENDENCY]` | reconcile_required | `payments.test.ts` |
| H2 | B2C payout | POST | `/api/v1/payments/payouts/b2c` | driver, admin, operator; `Idempotency-Key` | `phone_e164`, `amount_minor`, optional `driver_id`, command/currency/remarks/occasion -> 201 `{status,payout}` | `Idempotency-Key` | online_only | `payments.test.ts` |
| H2 | Payout read | GET | `/api/v1/payments/payouts/:payoutId` | Driver owner/admin/operator | 200 `{status,payout}` | None | reconcile_required | `payments.test.ts` |
| H2 | B2C result webhook | POST | `/api/v1/payments/callbacks/b2c/result` | Public; secret/allowlist | Daraja result -> `{ResultCode:0,ResultDesc:"Accepted"}` | Conversation/Originator IDs | online_only | `payments.test.ts` |
| H2 | B2C timeout webhook | POST | `/api/v1/payments/callbacks/b2c/timeout` | Public; secret/allowlist | Daraja timeout -> `{ResultCode:0,ResultDesc:"Accepted"}` | Conversation/Originator IDs | online_only | `payments.test.ts` |
| H2 | Record cash debt | POST | `/api/v1/payments/cash-debts` | driver, admin, operator | `order_id`, `gross_fare_minor`, `commission_minor`, optional admin `driver_id` -> 201 `{status,debt}` | `(driver_id,order_id)` DB unique | reconcile_required | `payments.test.ts` |
| H2 | Settle cash debt | POST | `/api/v1/payments/cash-debts/:debtId/settle` | driver owner/admin/operator | `amount_minor` -> 200 `{status,debt}` | `[AUDIT_DEPENDENCY]` | reconcile_required | `payments.test.ts` |

## Sync

| Slice | Feature | Method | Route | Auth/Role | Request/Response | Idempotency | Offline | Test |
|---|---|---|---|---|---|---|---|---|
| Core | Signed/standard sync action | POST | `/api/v1/sync/action` | `[AUDIT_DEPENDENCY]` route does not itself use `authorizeRole` | `{idempotency_key,action_type,payload}` -> `{status,message}` | `idempotency_key` | queue/reconcile_required | `sync.test.ts`, `SyncController.test.ts` |
| Core | Offline ledger batch | POST | `/api/v1/sync/offline-batch` | `[AUDIT_DEPENDENCY]` route does not itself use `authorizeRole` | `{driverId,deviceId,rows,batchSignatureHex,lastValidServerHash}` -> `{status,message,acceptedRows}` | Batch and row receipt/device sequence | reconcile_required | `sync.test.ts` |
| Core | Dispatch offer | GET | `/api/v1/sync/dispatch-offers/:orderId` | driver, owner matching offer | 200 `{status,offer}` or 404 | None | cache/reconcile_required | `dispatchOffers.test.ts` |

## Community and helpline

Additional verified capability routes exist in `src/routes/community.ts` and `src/routes/helpline.ts`; exact aggregate table detail is delegated to code/test until Prompt 2. Verified mount points: `/api/v1/community` and `/api/v1/helpline`.

- Community operations: subscriptions, follows, comment list/create/moderation.
- Helpline operations: channels, sessions, complaints, complaint status.

`[AUDIT_DEPENDENCY]`: full route-level request/response column verification for every community/helpline mutation.
