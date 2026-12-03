# Frontend Boundaries

## Shared Core

The shared package/module boundary should contain only platform-neutral contracts and helpers:

- TypeScript DTO and enum mirrors generated or manually frozen from `ENDPOINT_REGISTRY.md`.
- Request validation and field-name constants.
- API client with bearer-token injection and centralized `/api/v1` base URL.
- Error normalizer that preserves `status`, `code`, `message`, and optional `details`.
- Idempotency helpers for stable request keys and offline queue keys.
- Locale and dialect formatters.
- Semantic design tokens: color, typography, spacing, elevation, focus, and motion.
- Offline state selectors and queue/reconciliation state types.

## Mobile-native layer

- React Native/Expo UI consumes Shared Core contracts.
- `expo-sqlite` owns the device-local database.
- Required SQLite properties:
  - WAL journal mode.
  - Prepared statements or parameterized `?` bindings.
  - Injectable in-memory database/store for tests.
  - Append-only `offline_sync_queue`.
  - Stable SHA-256 idempotency key derivation.
  - Signed or device-sequenced ledger envelope support.
- `expo-secure-store` should own refresh/access secrets and device secrets.
- Network failure must preserve queue rows and never delete an acknowledgement-pending mutation.
- A `401` must clear only the in-memory/restricted bearer state appropriate to the session, then trigger reauthentication or guest refresh; queued mutations must remain untouched.

## Web portal/handoff layer

`[AUDIT_DEPENDENCY]`: no web portal implementation was found. If introduced, it must use the Shared Core API/error/idempotency modules while replacing native SQLite and secure-store implementations with browser-owned storage/handoff adapters.

Browser storage must not be documented as a substitute for `expo-secure-store` on mobile.

## Platform isolation rules

- Shared Core must not import `expo-*`, `react-native`, browser globals, or Express.
- Native and web adapters expose the same interfaces for:
  - Secure session storage.
  - Local mutation queueing.
  - Network connectivity state.
  - Local state cache.
  - Reauthentication behavior.
- UI components remain platform-specific and receive normalized domain data.
