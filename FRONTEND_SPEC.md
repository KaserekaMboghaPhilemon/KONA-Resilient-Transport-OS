# KONA Backend-to-Frontend Specification

Audit scope: `src/index.ts`, `src/routes/`, `src/controllers/`, `src/services/`, `src/repositories/`, `src/middleware/`, `src/storage/`, `migrations/`, and the frontend surfaces under `src/features/`, `src/preview/FrontendStagePreview.tsx`, `src/web/WebAppShell.tsx`, `src/client/`, and `src/i18n/`.

This document is a frontend implementation contract. `[AUDIT_DEPENDENCY]` identifies behavior exposed by code or stored in data models but without a confirmed HTTP route or complete frontend binding.

## 1. System & Auth Overview

### Authentication

- The API accepts `Authorization: Bearer <access_token>`. Missing bearer headers are anonymous for public routes; a malformed Authorization header returns `401 {status:"error",message:"Invalid Authorization header."}`.
- Expired/revoked/invalid bearer tokens return `401` with an appropriate authentication message.
- Bearer identity is `{userId, role, deviceId, familyId, jti}`. The normalized roles are `guest`, `client`, `driver`, `admin`, and `operator`.
- Client UI should never send or normalize `PASSENGER`/`passenger` as a persisted operational role. UI may label a passenger guest as "Passenger", but it must store/use `guest`.
- Guest session creation is public:
  - `POST /api/v1/accounts/guest-sessions`
  - Payload: `{device_id:string, phone_e164?:"+..." , preferred_locale?:string}`
  - Response: `{status:"ok", guest_session:GuestSession, access_token:string}`
  - Guest bearer TTL and refresh TTL are 24 hours in the guest-session implementation. Guest session expiry is also 24 hours.
- No public login, token issue, refresh rotation, refresh, or family revoke HTTP route is mounted. `AuthSessionService.rotateRefreshToken()` and `revokeFamily()` exist in code, but must be marked `[AUDIT_DEPENDENCY]` until a route is confirmed. Do not invent login/refresh calls.
- `SessionManager` persists access/identity state in secure storage. Restore/expiry/401 handling must clear or invalidate the access token, show re-authentication or guest recovery, and preserve the outbox.
- On `401`, call the unauthorized handler, preserve queued mutations and idempotency keys, attempt refresh only through a future confirmed route, then re-enter guest recovery or login. Never clear the offline queue automatically.
- Guest conversion requires a `client` bearer matching `client_id`, then server ownership checks against the guest session. Preserve guest outbox keys during conversion.

### Roles and protected routes

- `client`: passenger bookings, own passenger orders, most passenger payments, profile, client communication, subscriptions/follows/reviews as allowed.
- `guest`: guest profile/session, passenger quote, guest-owned order ETA, communication, helpline, i18n and selected community operations.
- `driver`: assigned dispatch/ETA/telemetry, driver payments/payout/debt, driver communication and growth/support features.
- `admin`/`operator`: administrative configuration, organizations/contracts, refunds, moderation, payout oversight, complaint status and support transitions.
- Protected route middleware returns `401` when bearer/identity is missing and `403 {status:"error",message:"Insufficient role."}` for wrong roles.
- Ownership is additionally enforced for guest sessions, passenger orders, payments, payouts, dispatch offers and communication.

### Idempotency

- Passenger order creation requires `Idempotency-Key` (maximum 128 characters). Reuse with the same canonical booking returns replay; reuse with a different booking payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- STK checkout and B2C payout require `Idempotency-Key`. Enterprise reserve/settle require `Idempotency-Key`.
- Sync action requires a non-empty `idempotency_key` in JSON. Duplicate actions are suppressed. Versioned ledger actions use device ID, increasing device sequence, payload hash and receipt; replay/gaps/conflicts are rejected.
- The mobile API client also derives/persists keys. Outbox state is keyed by idempotency key and must never be regenerated for an existing queued item.
- Webhook dedupe: STK uses CheckoutRequestID/MpesaReceiptNumber; C2B uses TransID; B2C uses Originator/Conversation identifiers.
- Outbox replays preserve the original HTTP method, URL, body and key. 401 pauses/retries auth; 400/422 marks `failed`; 408 requires reconciliation; network/retryable statuses use exponential backoff with jitter up to 30 seconds, max 5 retries.

### Offline, cache and sync rules

- Outbox states: `pending`, `retrying`, `synced`, `failed`. Fields: `sequence`, `idempotency_key`, `method`, `url`, `body`, `retry_count`, `created_at`, `updated_at`, `next_attempt_at`, `last_error`, `reconciliation_payload`.
- UI must show pending/retrying/synced/failed counts, last error, manual retry and reconciliation-required badges. Do not discard failed or replayed actions.
- Offline-safe: cached language catalog/bundles, helpline/channel copies, passenger order snapshots and outbox mutations. Live quotes, payment checkout and live provider reconciliation require connectivity.
- After connectivity returns: flush pending/retrying outbox items sequentially in sequence order, refresh active order/payment/dispatch/ETA data, then clear only server-confirmed `synced` items.
- Device ledger sync requires a signed batch envelope: `driverId`, `deviceId`, `rows[]`, `batchSignatureHex`, `lastValidServerHash`. Each row: `id`, `payload`, `previous_row_hash`, `row_signature`, optional `device_id`, `device_seq`, `envelope_version` (`ledger-envelope-v1` or `legacy-v1`).
- SMS is a fallback transport, not a browser API dependency. Webhooks and SMS frames are provider-facing and must not expose secrets in frontend logs.

### Request and error conventions

- JSON limit is 32 KB; URL-encoded limit is 16 KB with at most 20 parameters.
- IDs are RFC-like UUID v1-v8 variants. Coordinates: latitude -90 to 90, longitude -180 to 180. E.164: `^\+[1-9]\d{1,14}$`.
- Normal application error: `{status:"error", code:"...", message:"...", details?:...}`. Route-specific business errors may omit `code` (for example communication, growth and synchronization routes).
- Common statuses: `400` validation/malformed JSON, `401` auth, `403` role, `404` resource/route, `409` conflict, `410` expired guest session, `413` payload size, `422` quote unavailable/not qualified, `503` unavailable ETA/config, `500` internal/provider unavailable.

## 2. Complete Feature & Endpoint Inventory

### Accounts/Auth

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/accounts/guest-sessions` | Public | JSON `{device_id:string required non-empty, phone_e164?:E164|null, preferred_locale?:non-empty}` | `201 {status:"ok",guest_session,access_token}`; 400 validation, 413, 500 | Guest onboarding/device recovery screen. Loading, validation, offline fallback, session created/expiry. Create once/device, persist access token, show locale. |
| `GET /api/v1/accounts/guest-sessions/:guestSessionId` | guest owner/admin/operator | UUID path | `200 {status:"ok",guest_session}`; 400/401/403/404/410 | Guest session/expiry view. Readable fields: device_id, phone_e164, preferred_locale, active_order_id, converted_client_id, expiry/dates. Refresh on return. |
| `POST /api/v1/accounts/guest-sessions/:guestSessionId/convert` | client; matching `client_id` | `{client_id:UUID}` | `200 {status:"ok",guest_session}`; 400/401/403/404/409/410 | Account-link conversion confirmation. Merge guest identity, preserve pending outbox and idempotency keys, then switch from guest to client role. |
| `GET /api/v1/accounts/profiles/me` | client/driver/admin/operator | No body/query | `200 {status:"ok",profile}`; creates default profile if absent | Profile screen. Display locale, dialect, verification (`unverified/pending/verified/suspended`), metadata, timestamps. Loading/empty/error/success. |
| `PUT /api/v1/accounts/profiles/me` | client/driver/admin/operator | Optional `{preferred_locale:string, dialect_tag:string|null, verification_status enum, metadata_json:object}` | `200 {status:"ok",profile}`; 400/401/403 | Editable profile form; optimistic update; queue mutation offline? The route has no confirmed idempotency key, so require reconciliation/lease rules rather than fabricating one. |
| `POST /api/v1/accounts/organizations` | admin/operator | `{name,org_type enum[enterprise,ngo_cbo,fleet_partner,government],contact_phone_e164 E164,contact_email?:string|null,default_currency_code?:string}` | `201 {status:"ok",organization}` | Admin organization setup form. Fields: org_id/type/contact/currency/active/dates. Loading/error/created. Idempotency `[AUDIT_DEPENDENCY]`. |
| `POST /api/v1/accounts/organizations/:orgId/contracts` | admin/operator | `{contract_code, allowance_unit[mileage_meters/trip_count],total_quota positive safe integer,allowed_vehicle_tiers[boda,tuk_tuk,car] nonempty unique, max_per_trip_quota?:positive|null,status?:draft/active/exhausted/expired/suspended,starts_at,expires_at}` | `201 {status:"ok",contract}` | Contract creation/management screen. Show quota reserved/consumed/remaining, tiers, status and dates. Submit validation and success/error. |
| `POST /api/v1/accounts/organizations/:orgId/members` | admin/operator | `{subject_id UUID,subject_role[client,driver,admin,operator],org_role[org_admin,org_dispatcher,org_worker],worker_badge_code?:string|null,status?:active/suspended}` | `201 {status:"ok",member}` | Organization member form and roster. Display membership_id/org/subject/org role/badge/status/dates. |
| `POST /api/v1/accounts/organizations/:orgId/tokens` | admin/operator | `{contract_id UUID,assigned_membership_id?:UUID|null,allocated_quota?:positive|null,allowed_vehicle_tiers?:boda/tuk_tuk/car[]|null,expires_at future date}` | `201 {status:"ok",access_token,token_record}`; token record omits hash | Secret-one-time display of worker access token plus token record (prefix/quota/tiers/expiry/status). Copy/download, confirm display, never log or queue raw token. |
| `POST /api/v1/accounts/organizations/tokens/reserve` | client/guest; `Idempotency-Key` | `{access_token,order_id UUID,requested_units positive,vehicle_tier[boda,tuk_tuk,car]}` | `200 {status:"ok",redemption}` | Enterprise allowance reservation UI. Show redemption status reserved/settled/released and reserved/settled units. On offline queue preserve key and reconcile. |
| `POST /api/v1/accounts/organizations/tokens/settle` | driver/admin/operator; `Idempotency-Key` | `{settled_units positive-or-zero-safe-integer}` | `200 {status:"ok",redemption}` | Settlement screen for completed trip. Show cannot-exceed reserved units, status and post-settlement quota. |

No mounted public login route or refresh route exists.

### Passenger Quotes & Orders

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/passenger/quotes` | guest/client | JSON `{pickup:{label<=160 chars,latitude[-90,90],longitude[-180,180]},destination same,vehicle_tier[BODA_BODA,SMALL_CAR_TAXI,MINIBUS_BUS,CARGO_LORRY],terrain_type[PAVED,GRAVEL,MUD_TRACK],order_mode[NORMAL,EMERGENCY]}` | `200 {status:"ok",quote,requested_by_role}`; 400; 422 `QUOTE_UNAVAILABLE` | Quote/loading/ready/error; route map, pickup/destination, tier, terrain, distance, ETA, expiry, fare table. Quote is online-only and expires 5 minutes. |
| `POST /api/v1/passenger/orders` | client; `Idempotency-Key` <=128 chars | `{action_type?:"CREATE_TRIP",payload:{...PassengerBookingInput}}` or direct PassengerBookingInput | `201 {status:"ok",order}`; 400; 409 `IDEMPOTENCY_KEY_REUSED`; 422 quote unavailable | Booking confirmation. States loading/offline queued/error/confirmed. Cache order and poll every 5 seconds while active. Queue direct POST with generated stable key. |
| `GET /api/v1/passenger/orders/:orderId` | client owner | UUID path | `200 {status:"ok",order}`; 400/401/403/404 | Live trip view. Poll 5 seconds. Render `order_id,status,active_driver_id,pickup/destination labels,tier,terrain,mode,distance,ETA,fare,created_at`. |
| `POST /api/v1/passenger/orders/:orderId/cancel` | client owner | No body required | `200 {status:"ok",order}`; 404 `ORDER_NOT_FOUND`; 409 `ORDER_CANNOT_BE_CANCELLED` | Confirmation dialog, cancel action, cancelled state. No optimistic status change until server response unless offline mutation policy is explicitly introduced. |

Passenger order statuses: `pending_payment`, `escrow_locked`, `awaiting_driver`, `assigned`, `en_route_pickup`, `in_trip`, `completed`, `settled`, `cancelled`, `expired`, `reversed`.

Passenger quote/order objects expose minor-unit fares in KES and both distance/ETA estimates. UI must format using currency without assuming integer major units.

### Telemetry & ETA

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/telemetry/batch` | Driver cryptographic headers, not normal role middleware | Headers `x-kona-driver-id` UUID, `x-kona-signature`; JSON `{trip_id UUID,payload_b45 string <=16384 chars,point_count integer 1-10,idempotency_key 64 hex chars,accuracy_meters?: (number|null)[] length=points,request_timestamp?:number}` | `200 {status:"ok",message:"Telemetry batch stored.",acceptedPoints}`; 400/401/409/413/500 | Native driver background-location/foreground fallback. Encode 4-field points (`lat,lng,speedOrEmpty,timestampMs`) Base45, preserve batch key and accuracy array, batch 1-10 points, sign payload and clock-check. Show sync queued/sending/confirmed/failed; no guest UI. |
| `GET /api/v1/telemetry/pickup-eta/:tripId` | driver assigned / client owner / guest owner | UUID path | `200 {status:"ok",pickup_eta,...}` or `stale`; 400/401/404/409/503/500 | Live ETA card on passenger and driver screens. Poll in trip pickup phase. Render ETA/distance/stale, unmapped pickup guidance, BLE scan policy, pickup anchor, landmark/voice cues, SMS/Base45/USSD summaries. |
| `GET /api/v1/sync/dispatch-offers/:orderId` | driver owner/matching offered/active | UUID path | `200 {status:"ok" or "stale",offer:{dispatch_offer_id,order_id,payload}}`; 400/401/404/500 | Driver dispatch offer modal/card. Poll/refetch, countdown to `expires_at`, accept/decline actions, H3/proximity/allocation and distance/ETA fields. Driver UI must not show offers for another driver. |

Pickup ETA response fields include `pickup_eta` estimate, `unmapped_pickup_guidance`, `ble_scan_policy`, optional `pickup_anchor`, optional `pickup_cues`, `sms_summary`, `base45_summary`, `ussd_summary`. A stale `503` may indicate missing confirmed vehicle/terrain metadata.

Accepted telemetry timestamps: after 2000-01-01 and no more than 5-minute request clock skew (constant `REQUEST_CLOCK_SKEW_MS`, inspect as runtime constant), decoded bytes <=8192, speed <=100 m/s, accuracy <=100000 m.

### Payments & Receipts

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/payments/checkout/stk` | client/driver/guest/admin/operator; `Idempotency-Key` | `{purpose[trip_fare,mileage_topup,wallet_topup,enterprise_topup],payer_phone_e164 E164,amount_minor positive safe integer,order_id?:UUID,currency?:non-empty default KES}` | `201 {status:"ok",intent}`; 400/401/403/409/500 | Passenger Hub completed-trip payment card: M-Pesa STK, fare, E.164 phone, loading/awaiting/terminal/offline. Persist and reuse the exact attempt key after uncertain responses; a deliberate new attempt gets a new key only after a terminal intent. Do not offer unverified Airtel/MTN/Card/Flutterwave/Paystack rails. |
| `GET /api/v1/payments/intents/:intentId` | owner/admin/operator | UUID path | `200 {status:"ok",intent}`; 400/401/403/404 | Intent status card; poll every 5 seconds while initiated/pending. Show an official receipt only when the server reports `succeeded` and includes a non-empty provider receipt number. |
| `POST /api/v1/payments/intents/:intentId/reconcile` | owner/admin/operator | No body | `200 {status:"ok",intent}` | Manual reconciliation while `pending_provider`; do not present request acceptance or an STK prompt as payment success. |
| `POST /api/v1/payments/intents/:intentId/refund` | admin/operator | No body | `200 {status:"ok",intent}` | Admin refund action/confirmation, status change to `refunded`, audit reason/metadata UI. Idempotency `[AUDIT_DEPENDENCY]`. |
| `POST /api/v1/payments/payouts/b2c` | driver owner/admin/operator; `Idempotency-Key` | `{phone_e164,amount_minor positive,driver_id?:UUID admin/operator only,command_id?:BusinessPayment/SalaryPayment/PromotionPayment,currency?:string,remarks?:string,occasion?:string}` | `201 {status:"ok",payout}`; 400/401/403/409/500 | Driver earnings payout form or admin payout console. Render statuses `initiated/pending_provider/succeeded/failed/timed_out/reversed`. |
| `GET /api/v1/payments/payouts/:payoutId` | driver owner/admin/operator | UUID path | `200 {status:"ok",payout}` | Payout detail/status/receipt/error. Poll pending. |
| `POST /api/v1/payments/callbacks/stk` | Provider secret/IP trust | Daraja STK callback JSON; alternative `x-mpesa-webhook-secret` or `?token=` | `{ResultCode:0,ResultDesc:"Accepted"}` | Provider integration only; no normal passenger UI action. Callback result can trigger receipt polling. |
| `POST /api/v1/payments/callbacks/c2b/validate` | Provider secret/IP trust | C2B `{TransID?,TransAmount,MSISDN?,BillRefNumber?,...}` | Daraja C2B validation object | Provider integration only. |
| `POST /api/v1/payments/callbacks/c2b/confirm` | Provider secret/IP trust | C2B `{TransID?,TransAmount,MSISDN?,BillRefNumber?,...}` | Daraja C2B confirmation object | Provider integration only. |
| `POST /api/v1/payments/callbacks/b2c/result` | Provider secret/IP trust | Daraja `{Result,OriginatorConversationID,ConversationID,TransactionID/Receipt/ResultCode/ResultDesc}` | `{ResultCode:0,ResultDesc:"Accepted"}` | Provider integration only. Refresh payout. |
| `POST /api/v1/payments/callbacks/b2c/timeout` | Provider secret/IP trust | Daraja timeout fields | `{ResultCode:0,ResultDesc:"Accepted"}` | Provider integration only. Mark payout timed out/reconcile. |
| `POST /api/v1/payments/cash-debts` | driver/admin/operator | `{order_id UUID,gross_fare_minor positive,commission_minor >=0,driver_id?:UUID admin/operator}` | `201 {status:"ok",debt}`; 400/401/403/409 | Trip completion/debt UI. Show `open/partially_settled/settled/waived`, gross, commission, settled and remaining. |
| `POST /api/v1/payments/cash-debts/:debtId/settle` | driver owner/admin/operator | `{amount_minor positive}` | `200 {status:"ok",debt}` | Settlement form with remaining balance, loading, success/error. |

Payment intent statuses: `initiated`, `pending_provider`, `succeeded`, `failed`, `cancelled`, `expired`, `refunded`. Payout statuses: `initiated`, `pending_provider`, `succeeded`, `failed`, `timed_out`, `reversed`.

Cash checkout is not a route. Cash trips are authorized/completed through trip orchestration and create commission debt through `/cash-debts`; UI must not advertise or submit a generic cash checkout mutation.

### Offline Sync & Outbox

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/sync/action` | `[AUDIT_DEPENDENCY]` route has no `authorizeRole`; signed envelopes use SMS/ledger verification | `{idempotency_key non-empty,action_type[CREATE_TRIP,START_RIDE,UPDATE_FARE,END_RIDE,BOOKING_LOCK,BOOKING_REVERSAL,TRIP_SETTLEMENT,ORDER_STATUS_UPDATE,DRIVER_LOCATION_UPDATE,DISPATCH_OFFER_RESPONSE,MILEAGE_DEDUCTION],payload:object; signed ledger fields may include __kona_signature_hex,__kona_raw_wire,__kona_sender,device_id,device_seq,envelope_version}` | `200 {status:"ok",message:"Action processed successfully."}`; 400/401 | Outbox/sync console and native/SMS fallback. Show queued/sending/synced/failed. Replay key, preserve payload and signed envelope. |
| `POST /api/v1/sync/offline-batch` | `[AUDIT_DEPENDENCY]` route has no role middleware; driver secret verifies batch | `{driverId,deviceId,rows[],batchSignatureHex,lastValidServerHash:string|null}` | `200 {status:"ok",message:"Offline batch reconciled and committed successfully.",acceptedRows}`; 400 verification with breachType/failedRowId; 401; 500 | Batch reconciliation screen. Show accepted, failed row, breach state and suspended-audit warning. Manual retry requires chain/hash re-read. |

Sync action payload requirements: `CREATE_TRIP` uses trip/booking payload; `START_RIDE/UPDATE_FARE/END_RIDE` require `order_id` or `trip_id`, with numeric fare field for update; ledger actions require `order_id` and authenticated `driver_id`. Offline batch is driver-only operationally.

The SMS gateway route is provider-facing:

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/sms/gateway-webhook` | HMAC/signature, timestamp and/or IP trust per environment | Form/JSON sender `from|From`, text `text|Body`; telecom segments | `200 ok`, `202 accepted`, `400`, `401`, `503`, `500` | No regular UI. SMS/USSD fallback must display segment waiting, received and delivery failure states; never expose webhook secrets. |

### Helpline & SOS

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `GET /api/v1/helpline/channels` | client/driver/guest/admin/operator | Query `region_code?:string`, `locale?:string` | `200 {status:"ok",channels}` | Helpline directory, loading/empty/error/offline cache. Fields helpline_id, region, label, channel type, contact, locales, priority, 24x7, active/dates. |
| `POST /api/v1/helpline/sessions` | client/driver/guest/admin/operator | `{helpline_id?:UUID|null,order_id?:UUID|null,locale?:string,urgency?:standard/urgent/sos}` | `201 {status:"ok",session}` | SOS confirmation/dialer. Render session id/caller/helpline/order/locale/urgency/status/dates. Offline: no false confirmation; use USSD/SMS fallback. |
| `POST /api/v1/helpline/complaints` | client/driver/guest/admin/operator | `{against_id?:UUID|null,against_role?:client/driver/organization/platform|null,order_id?:UUID|null,category:safety/fare_dispute/misconduct/vehicle_condition/accessibility/contract_dispute/other,severity?:low/medium/high/critical,description non-empty,source_locale?:string,evidence_refs?:unknown[]}` | `201 {status:"ok",complaint}` | Complaint form. Fields, evidence upload refs, category/severity/description/locale. Loading/queued/error/submitted/under review. |
| `GET /api/v1/helpline/complaints/:complaintId` | client/driver/guest/admin/operator; ownership enforced by service | UUID path | `200 {status:"ok",complaint}`; 404 otherwise | Complaint detail/timeline. Render complainant/against/order/category/severity/description/evidence/status/resolution/dates. |
| `PATCH /api/v1/helpline/complaints/:complaintId/status` | admin/operator | `{to_status:submitted/under_review/escalated/resolved/dismissed,resolution_note?:string|null}` | `200 {status:"ok",complaint}` | Admin status workflow and resolution note; confirm transitions, show audit update. |

Current frontend Helpline screen displays channels and SOS confirmation, but does not load channels or expose complaint submission/detail/status workflows.

### i18n & Locales

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `GET /api/v1/i18n/languages` | Public | Query `q?:non-empty,country?:non-empty,category?:regional_indigenous/national_official` | `200 {status:"ok",total,languages}` | Searchable language modal with endonym, English name, aliases, category, countries/flags, custom bundle flag. Loading/empty/error/cache. |
| `GET /api/v1/i18n/bundle?locale=<code>` | Public | `locale?:non-empty`; default/English behavior handled by service | `200 {status:"ok",locale,version,strings}`; ETag and `public,max-age=300`, no-store not used | Load/cache bundle and merge English fallback. Render RTL for RTL locales, low-data option and cached indicator. |
| `POST /api/v1/i18n/translate` | client/driver/guest/admin/operator | `{target_locale non-empty,source_locale?, text:string OR items:array<{id?,text:string}>}` | `200 {status:"ok",results:[{id?,source_text,translated_text,source_locale,target_locale,provider,cached,fallback_used}]}` | Translation controls, batch text UI/voice copy, loading/cached/fallback/error. Batch is preferred for multiple UI strings. |

The only bundle route is query-based. `/api/v1/i18n/bundle/:languageCode` does not exist.

### Communications

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/communications/threads` | client/driver/guest | `{participants: array max49 [{id UUID,role client/driver/guest}],thread_type?:direct/group,title?:string,Idempotency-Key or body.idempotency_key required and matching}` | `201 {status:"ok",thread}` | Start chat/thread modal. Loading/created/participant error. Participant cannot reuse caller ID with another role. |
| `GET /api/v1/communications/threads?limit=20` | client/driver/guest | limit integer string 1-50; default 20 | `200 {status:"ok",threads}` | Thread inbox, polling/manual refresh, empty/loading/error. |
| `GET /api/v1/communications/threads/:threadId` | participant client/driver/guest | UUID path | `200 {status:"ok",thread}` or 404 | Thread header/title/status/participants. |
| `POST /api/v1/communications/threads/:threadId/messages` | participant client/driver/guest | `{message_type?:text/voice_note,channel app/sms/ussd/ble,recipient_id?/recipient_role?,body?,locale?,dialect_tag?,voice_note?:{duration_seconds,mime_type,attachment_ref},Idempotency-Key or body.idempotency_key}` | `200 {status:"ok",message,fallback}` | Chat composer. Text/voice-note, send/loading/queued/delivered/read/error. `call_signal` rejected here. |
| `POST /api/v1/communications/threads/:threadId/translate` | participant client/driver/guest | `{text required string,source_locale required string,target_locale required string}` | `200 {status:"ok",text,source_locale,target_locale,translated,fallback}` | Translate-original/translated toggle, fallback state. |
| `POST /api/v1/communications/threads/:threadId/call-signals` | participant client/driver/guest | `{recipient_id UUID,recipient_role client/driver/guest,call_session_id?,masked_contact_ref string,state initiated/ringing/connected/ended/fallback,fallback_channel sms/ussd/none,channel?,Idempotency-Key/body key}` | `200 {status:"ok",message,fallback}` | Masked call UI, calling/ringing/connected/ended/fallback. No raw contact number. |
| `POST /api/v1/communications/messages/:messageId/delivered` | participant client/driver/guest | UUID path | `200 {status:"ok",receipt}` | Automatically mark delivered after thread message enters viewport. |
| `POST /api/v1/communications/messages/:messageId/read` | participant client/driver/guest | UUID path | `200 {status:"ok",receipt}` | Automatically mark read on open/read action. |

Communication route errors: `400 INVALID_INPUT`, `404 NOT_FOUND`, `409 THREAD_CLOSED/IDEMPOTENCY_CONFLICT`, `401` auth, `500` unavailable.

### Community & Social

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/community/subscriptions` | client/driver/guest/admin/operator | `{topic service_alerts/corridor_updates/safety_bulletins/product_updates/promotions,channel in_app/sms/ussd/email,destination?:string|null,locale?:string}` | `200 {status:"ok",subscription}` | Notification preferences screen. Loading/active/offline/error; destination/locale/topic/channel. |
| `DELETE /api/v1/community/subscriptions/:subscriptionId` | matching subscriber role | UUID path | `200 {status:"ok",subscription}` | Unsubscribe toggle/action and confirmation. |
| `POST /api/v1/community/follows` | client/driver/admin/operator | `{target_id UUID,target_type driver/organization/corridor}` | `200 {status:"ok",follow}` | Follow button/list. Optimistic active state then server reconciliation. |
| `DELETE /api/v1/community/follows` | client/driver/admin/operator | `{target_id UUID,target_type enum}` | `200 {status:"ok",follow}` | Unfollow action; show unfollowed state. |
| `GET /api/v1/community/comments?target_type=&target_id=&parent_comment_id?=` | all roles incl guest | required `target_type[corridor,announcement,driver_profile,trip_post]`, required `target_id non-empty`, optional parent UUID | `200 {status:"ok",comments}` | Comment feed/thread. Loading/empty/error/offline, nested replies, flags. |
| `POST /api/v1/community/comments` | client/driver/admin/operator | `{target_type enum,target_id non-empty,parent_comment_id?:UUID|null,body non-empty,source_locale?:string}` | `201 {status:"ok",comment}` | Composer, optimistic published comment, moderation state, locale. |
| `PATCH /api/v1/community/comments/:commentId/moderate` | admin/operator | `{status:published/flagged/hidden}` | `200 {status:"ok",comment}` | Moderator controls and status badge, require confirmation for hide. |

### Growth, Referrals, Reviews & Support

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `POST /api/v1/growth-support/referrals/codes` | client/driver (admin/operator also role middleware) | `{currency_code non-empty,reward_amount_minor number/string,max_uses?:positive|null,expires_at?:string|null,Idempotency-Key/body key required}` | `201 {status:"ok",referral_code}` | Referral creation screen. Copy/share code, uses remaining, expiry/reward/currency. |
| `GET /api/v1/growth-support/referrals/codes/:code` | client/driver/admin/operator | non-empty path code | `200 {status:"ok",referral_code preview}` or 404 | Referral redeem/preview card: code, reward, uses, expiry. |
| `POST /api/v1/growth-support/referrals/attributions` | client/driver | `{code non-empty,Idempotency-Key/body key}` | `201 {status:"ok",attribution}` | Apply referral form, pending/rewarded/rejected status and qualifying order. |
| `POST /api/v1/growth-support/referrals/rewards/qualify` | admin/operator | `{attribution_id UUID,qualifying_order_id UUID,key}` | `200 {status:"ok",reward}` | Admin qualification review and posted reward/ledger fields. |
| `POST /api/v1/growth-support/support/tickets` | client/driver | `{order_id?:UUID|null,category trip/payment/safety/pickup/driver/app/dispute/other,priority?:low/normal/high/urgent,channel?:app/sms/ussd,subject non-empty,description non-empty,key}` | `201 {status:"ok",ticket}` | Support ticket form. Compact summary and event timeline. Queue if offline if idempotency support is wired. |
| `GET /api/v1/growth-support/support/tickets/:ticketId` | submitter/admin/operator | UUID path | `200` ticket or 403/404 | Ticket detail/events/status/assignment/comment/channel/dates. |
| `PATCH /api/v1/growth-support/support/tickets/:ticketId/status` | authorized actor role; service enforces participant/admin rules | `{to_status open/triaged/in_progress/waiting_customer/resolved/closed,comment?:string|null,channel?:app/sms/ussd,key}` | `200 {status:"ok",ticket}` | Status transition control, comment, timeline and refresh. |
| `POST /api/v1/growth-support/reviews` | client/driver | `{order_id UUID,rating integer 1-5,review_text?:string|null,public_consent?:boolean,key}` | `201 {status:"ok",review}` | Post-trip rating/review form, consent toggle, success/replay. |
| `GET /api/v1/growth-support/trust/:role/:subjectId` | client/driver/admin/operator | path role `client|driver`, subject UUID | `200 {status:"ok",trust_summary,minimum_sample_size:5}`; trust_summary is null when unavailable | Trust/profile card. Only reveal average/count and minimum-sample rule. |

Growth-support custom errors use 400 invalid, 403 unauthorized/not participant, 404 not found, 422 not qualified, and 409 conflict/replay.

### Audit, Health & Root

| Method & exact path | Auth | Request / constraints | Exact response / statuses | Frontend view & interaction |
|---|---|---|---|---|
| `GET /health/live` | Public | None | `200 {status:"alive"}` | App startup/splash liveness indicator. |
| `GET /health/ready` | Public | None | `200 {status:"ready",dependencies:{postgres:"ok",redis:"ok"}}` or `503 {status:"degraded",dependencies...}` | Readiness/degraded banner, retry/maintenance state. |
| `GET /metrics` | Public (no route role) | None | Prometheus text | Admin/system monitoring only; never expose secrets or raw backend labels. |
| `GET /` | Public | None | `{status:"success",message:"KONA Transport OS API is running"}` | Optional landing/service-status. |
| `POST /api/v1/audit/clear-lock` | admin; legacy bearer can be allowed | `{deviceId:string,nonce non-negative integer,adminSignatureHex:string}` | `200 {status:"ok",message:"Remote sweep token generated.",sweepToken}`; 400/401/500 missing secret | Admin device-lock audit form. Never display signature secret; sweep token is sensitive and one-use operationally. |

### Data and migration capabilities

Backend tables/migrations support auth refresh families, device ledger sequences, trip telemetry, prepaid mileage, SMS/communication, growth/social, enterprise contracts, community, helpline/complaints, translation cache, payment intents/callbacks, payouts/commission debt and passenger order metadata. Frontend must treat these as data dependencies, not route existence, and must not call an endpoint unless listed and mounted above.

## 3. Missing or Unwired Frontend Coverage

### High-priority missing or mismatched live bindings

1. **Passenger order integration is partial**
   - Quote, create order, get order and cancel are bound through `ApiClient`.
   - Passenger quote UI requires a coordinate resolver. `FrontendStagePreview` only exposes live quote/order when a resolver and session exist.
   - Guest preview does not persist guest sessions, guest ETA or guest order ownership.
   - Guest booking UI currently blocks persisted booking and should display a sign-in/account conversion call-to-action rather than a confirmed/assumed client result.
   - Active client orders now poll `GET /passenger/orders/:orderId`; the current order status is highlighted in a lifecycle overview. The API does not expose a status-event history, so per-event timestamps are not shown.
   - Pickup ETA is fetched from `/telemetry/pickup-eta/:tripId` (the current backend resolves this identifier against `order_id`) while an assigned/en-route driver exists. Last response-received times are cached locally; stale, failed-refresh, and offline snapshots are labeled. No moving map or driver location stream is fabricated.
   - Online cancellation is server-confirmed and guarded against duplicate requests; a backend `409` leaves the last server status unchanged. Offline cancellation is unavailable and is not queued.

2. **Audio/Voice Assist on Passenger**
   - `PassengerHubScreen` provides browser speech-synthesis readouts and browser speech recognition when those APIs are available. Recognition results remain editable drafts and require explicit confirmation; applying a route label clears its coordinates and never triggers a quote or order. Manual text entry remains available on native platforms.
   - Browser recognition is disabled offline and in low-data mode. Native microphone capture, native speech synthesis/recognition, and communication voice-note send/receive are not wired.
   - `POST /speech/transcribe` and the `ApiClient.transcribeSpeech` method exist, but the passenger screen does not call them because there is no audio capture/upload adapter to provide a valid opaque attachment reference. Voice-note MIME, duration and attachment_ref validation, upload, and offline voice-note queue/replay remain unimplemented.
   - `/i18n/translate` calls for dynamic UI copy remain unimplemented.

3. **Driver dashboard**
   - `DriverHubScreen` is mostly static/preview.
   - Missing live dispatch offer load/countdown/action bindings to `GET /sync/dispatch-offers/:orderId`, signed sync action responses and dispatch offer acceptance/rejection.
   - Missing shift/online state reconciliation, background telemetry startup/stop, `/telemetry/batch` batch queue, pickup ETA, last-meter pickup and BLE scan state.
   - Missing live payouts, payout detail/polling, cash commission debt, debt settlement and earnings summary service binding. `DriverEarningsScreen` and `driverEarningsService` exist, but the preview uses static values and is not a complete live surface.
   - Missing current trip lifecycle controls for `START_RIDE`, `UPDATE_FARE`, `END_RIDE`, `ORDER_STATUS_UPDATE`, `DRIVER_LOCATION_UPDATE`, `MILEAGE_DEDUCTION` and offline ledger reconciliation.

4. **Admin dashboard**
   - `AdminDashboardScreen` is fully static: dispatch offers, payment reconciliation, queue/telemetry, network health and incidents are hard-coded.
   - Missing live organization, contract, member and worker-token flows from `/accounts/organizations*`.
   - Missing admin refund, payout, cash debt oversight and organization allowance settlement views.
   - Missing live complaint moderation/status, growth support ticket transitions and community comment moderation.
   - Missing `/health/ready` network health binding, `/metrics` operations view and `/audit/clear-lock` control.
   - The "3 dispatch offers", "2 payments", "12 corridors" and "1 incident" values have no backend source.

5. **Payments & receipts**
   - Passenger Hub has live-bound STK checkout, intent read, pending-provider reconciliation, persisted attempt idempotency, and cached intent restoration.
   - Receipt details are shown only for a server-succeeded STK intent with a provider receipt number; a succeeded intent without that number is explicitly not rendered as an official receipt.
   - Payment issue reports use the existing helpline complaint endpoint and show a submitted state only after its response; offline reports are not queued.
   - Offline M-Pesa checkout is intentionally not queued. The backend's Daraja sandbox/production mode is not included in the intent contract, so the UI must warn users to verify backend configuration before sending.
   - C2B callbacks, B2C result/timeout callbacks and refund/payout screens are unbound.
   - Cash debt detail is not bound despite the route; earnings currently uses static debt values.
   - Airtel, MTN, Flutterwave, Paystack and card placeholders must remain disabled/unverified.

6. **Guest/auth/session**
   - Guest session creation is not surfaced by the preview; no secure session-issue UI calls it.
   - Profile read/upsert, guest read/expiry/convert and role restoration are missing from the main shell.
   - No login/refresh/revoke UI route exists. Do not link to a non-existent endpoint.
   - Browser secure-storage strategy is `[AUDIT_DEPENDENCY]`; current `SessionManager` supports memory/expo style adapters and needs a production web adapter.

### Domain coverage gaps

- **Helpline:** `HelplineScreen` exists, but the preview passes `channels=[]`, does not load channels and has no complaint form/detail or admin status controls. SOS live binding exists but offline only shows an error, not a queued safety action. Channels and session response fields are not typed completely in preview.
- **Community:** `CommunityScreen` exists but preview shows an empty static feed with no subscription/follow/comment/moderate API calls. Missing pagination is not confirmed because the backend list route has no pagination.
- **i18n:** A locale modal and locale service exist, but preview locales are hard-coded and do not use `/i18n/languages` or cache/catalog loading. Bundle route is not fully live-bound in preview; only the separately implemented `LocaleService` calls it. Translation batch/single text endpoint has no UI binding.
- **Communications:** There is no frontend navigation, thread inbox, message composer, receipt, voice/call signal or translation UI. All `/communications` routes are currently missing.
- **Growth/support/referrals:** No frontend routes/components use `/growth-support/*`. Missing referral code/preview/reward, support ticket lifecycle, trip review and public trust UI.
- **Enterprise:** No frontend organization/contract/member/token UI exists.
- **Offline outbox:** `OfflineStore` and preview use it for passenger, but helpline/community/payment services implement partial helpers. There is no complete shell-level outbox panel, manual retry across all mutations, failed-item reconciliation or auth-pause recovery.
- **SMS/telemetry:** No low-bandwidth fallback UI for SMS segments, Base45 summaries or USSD summary; native background location and SMS reassembly are outside the web shell.
- **Admin audit:** No UI for sweep signature/device lock clearing.
- **Health:** No startup/maintenance state uses `/health/live` or `/health/ready`.

### Frontend shell and navigation mismatches

- The shell exposes Passenger, Driver, Admin, Language, Payments, Earnings, Community and Helpline. It does not expose Communications/Threads, Organizations/Enterprise, Referrals/Support Tickets/Reviews/Trust, Cash Debt, Complaint detail/moderation or Health/Audit.
- Role navigation is always visually present and is not bound to the current bearer role. This must be changed to filter or deny sections based on `guest/client/driver/admin/operator`.
- The admin nav is missing the Admin section in the test navigation list? It is present in `ROLE_NAV_ITEMS`, but preview tests do not always assert it and no live role guard protects it.
- `initialSection`/offline toggles are preview controls, not production session or network state.
- `frontendPreview` static estimates and hard-coded H3/BLE values must be clearly marked preview-only and replaced or disabled under live API mode.
- Passenger live trip, payment and helpline states need explicit loading/empty/offline/error/confirmed components. Several static preview sections only support one or two states.
- Community preview is always empty/offline or no live comments; Helpline channels are always empty; Driver/Admin/Earnings do not bind live services.

### Frontend client mismatches

- `src/client/endpoints.ts` does not include communications, growth-support, telemetry, health, audit or SMS routes. It must be extended before production feature binding.
- `ApiClient` currently generates an idempotency key for every non-GET request even where the route contract is not confirmed. Reconciliation mutations such as profile upsert/refund/reconcile should not invent or reuse unrelated keys; bind only where backend explicitly consumes a key or add a confirmed route contract.
- `SessionManager.getAccessToken()` calls expiry handling and may erase the access token before refresh. Since no refresh route is confirmed, UI must route to login/guest recovery and not imply automatic refresh.
- `OfflineStore` supports all HTTP methods represented by `OutboxRecord`, but it only partially classifies 408 and 504. UI must use normalized status and add reconciliation payload handling for telemetery/SMS/ledger cases.
- No complete frontend cache for guest session, profile, passenger ETA/dispatch, helpline channels, communities, enterprise or trust entities is implemented despite migration/storage entities support.

## 4. Minimum frontend state requirements

Every live mutation screen needs:

- `loading` while resolving coordinates, submitting or polling.
- `empty` for no order, thread, comment, channel, debt or referral.
- `offline` and `queued` with exact key/count/retry status.
- `error` with normalized backend code/message and field details.
- `confirmed`/`succeeded` only after a successful server response or server-confirmed replay.
- `stale` for ETA/dispatch estimates and provider statuses.
- Sensitive values hidden from UI logs: bearer, refresh token, guest access token, worker access token, HMAC/signatures, webhook secrets, admin sweep secret/token and raw wallet/phone secrets.

Every live list/detail screen should support deterministic refresh, bounded polling, stale cache and manual retry. Polling intervals already used by the preview are 5 seconds for passenger orders and payment intents.
