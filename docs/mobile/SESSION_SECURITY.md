# Mobile Session Security

## Passenger-only guest

Guest sessions are limited to guest-allowed actions. Guest-to-client conversion requires an authenticated `client` identity and matching client ID.

## Secure storage

- Use `expo-secure-store` for access tokens, refresh tokens, refresh-family context, and device secrets.
- Never write these values to `offline_sync_queue`, the local runtime cache, logs, analytics, or crash reports.
- Never store user PINs or M-Pesa secrets in SQLite.

## 401 handling

On `401`, preserve all outbox records and attempts. Attempt a confirmed refresh only through a verified HTTP contract. Because no refresh/revoke route is currently confirmed, that behavior remains `[AUDIT_DEPENDENCY]`. On refresh failure, send the user to reauthentication without clearing queued mutations.

## Reauthentication

Guest or authenticated identity changes must not regenerate mutation keys. After reauth, reconcile existing queue entries against server ownership and idempotency receipts.
