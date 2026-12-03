# KONA System Architecture

## Frozen baseline

This document freezes the implementation boundaries delivered by backend Slices A-H2. It does not redefine backend behavior.

### Runtime topology

- **Backend API:** Express 5 application in `src/index.ts`, mounted under `/api/v1`.
- **Primary data store:** PostgreSQL/Knex for server state.
- **Mobile edge:** `src/db/LocalDatabase.ts` implements an Expo SQLite WAL-backed local cache and append-only offline queue.
- **Sync transport:** `src/routes/sync.ts`, `src/controllers/SyncController.ts`, and signed offline ledger reconciliation.
- **Mobile native surfaces:** React Native components and Expo-compatible modules are partially present in `src/`; no complete Expo app manifest or navigator was found.
- **Responsive web portal:** `[AUDIT_DEPENDENCY]` — no dedicated web application package or route tree was found in the repository audit.

### Backend slices

| Boundary | Verified implementation |
|---|---|
| Slices A-B | Centralized error/validation middleware and global route fallback |
| Slices C-D | Auth/session, guest profiles, and account services |
| Slice E | Enterprise organization contracts and worker allowance tokens |
| Slice F-G | i18n registry, translation cache, UI bundles, and language search |
| Slice H1 | Payment intents, M-Pesa STK/C2B, callbacks, and reconciliation |
| Slice H2 | B2C payouts, refunds, cash commission debts, and four-method trip orchestration |

### Core API boundary

`createApp()` applies JSON limit `32kb`, URL-encoded limit `16kb`, bearer authentication, namespace rate limits, route mounts, 404 handling, and centralized 500-safe error handling.

Current mounted capabilities include accounts, community, helpline, i18n, payments, audit, SMS intake, sync, communication hub, growth support, and telemetry. Exact route contracts are in `docs/api-contracts/ENDPOINT_REGISTRY.md`.

### Data and reconciliation

- PostgreSQL tables are provisioned through `migrations/`.
- Offline mobile rows use SQLite `offline_sync_queue` with stable idempotency keys, FIFO replay, chain signatures, device IDs, and device sequence values.
- `/api/v1/sync/action` processes signed or unsigned actions according to action type.
- `/api/v1/sync/offline-batch` performs batch reconciliation and ledger verification.
- A replay is suppressed through processed idempotency keys and/or versioned device receipts.

### Security boundaries

- Bearer parsing and access-token verification occur before route authorization.
- Roles are `guest`, `client`, `driver`, `admin`, and `operator`.
- Refresh-family and access-token revocation are implemented in `AuthSessionService.ts`.
- M-Pesa public callbacks require a configured header/query secret or allowlisted IP.
- Callback URLs are checked against blocked provider substring names.

### Explicit dependencies

- Complete Expo application shell: `[AUDIT_DEPENDENCY]`
- Responsive web portal implementation: `[AUDIT_DEPENDENCY]`
- OpenAPI/Swagger contract artifact: `[AUDIT_DEPENDENCY]` (not found)
- Login/refresh/revoke HTTP routes: `[AUDIT_DEPENDENCY]` (session service exists; no public HTTP route was confirmed)
