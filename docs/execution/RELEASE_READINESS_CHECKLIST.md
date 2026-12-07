# KONA Release Readiness Checklist

## Contract freeze

- [ ] Endpoint registry accepted against route code and tests.
- [ ] OpenAPI or generated DTO source adopted.
- [ ] `[AUDIT_DEPENDENCY]` refresh/revoke routes confirmed.
- [ ] Community and helpline request/response DTOs frozen.
- [ ] Prepaid mileage frontend DTO and reconciliation contract confirmed.

## Security

- [ ] Bearer token verification and role ownership tested.
- [ ] Refresh and revocation flows confirmed.
- [ ] Tokens and secrets remain outside SQLite/logs/crash reports.
- [ ] M-Pesa callback allowlist/secret enforced.
- [ ] Callback base URLs contain no blocked provider substrings.

## Payments

- [ ] STK/C2B idempotency replay tests pass.
- [ ] STK reconciliation and timeout states pass.
- [ ] B2C success/failure/timeout/reversal tests pass.
- [ ] Cash debt, settlement, and uniqueness tests pass.
- [ ] Ledger split invariants remain balanced.

## Offline

- [ ] WAL and prepared statement behavior verified.
- [ ] Explicit queue transactions verified.
- [ ] FIFO retry state verified.
- [ ] 401 retains queued mutations.
- [ ] Reauthentication never regenerates idempotency keys.

## Accessibility and low-data

- [ ] Light, elevated-slate dark, high-contrast, and low-data modes verified.
- [ ] Minimum touch target is 48x48dp.
- [ ] Primary CTAs are 52-56dp.
- [ ] Numeric values use `tabular-nums`.
- [ ] Loading, empty, queued, error, and success states exist.

## Verification

- [x] `npx.cmd tsc --noEmit`
- [x] `npx.cmd tsc --noEmit --project tsconfig.dev.json`
- [x] `npx.cmd jest --runInBand`
- [x] Full Jest: 75 suites passed, 2 skipped; 648 tests passed, 9 skipped.
- [x] Backend source/migration diffs remain frozen.
- [ ] Expo build `[AUDIT_DEPENDENCY]`
- [ ] Web build `[AUDIT_DEPENDENCY]`
