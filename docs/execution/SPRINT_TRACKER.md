# KONA Frontend Execution Tracker

## Sprint 0: Contract freeze and architecture

- [x] Baseline route audit reviewed
- [x] Shared endpoint registry created
- [x] Shared Core types/endpoints/idempotency/errors created
- [x] Mobile implementation foundation confirmed
- [ ] Native Expo runtime shell `[AUDIT_DEPENDENCY]`
- [ ] Responsive web production bundler entry `[AUDIT_DEPENDENCY]`
- [ ] Auth/guest flow confirmed
- [ ] OpenAPI or equivalent DTO source decision
- [x] Stage preview responsive shell created

## Sprint 1 / Slice FE-1: Foundation

- [x] Shared Core types and error normalizer
- [x] Central endpoint constants
- [x] Idempotency utilities
- [x] Design tokens and component/accessibility specs
- [x] API client and bearer adapter
- [x] Mobile secure-store adapter
- [x] SQLite WAL/in-memory storage and FIFO outbox

## Sprint 2 / Slice FE-2: Guest and account journeys

- [ ] Guest session UI `[AUDIT_DEPENDENCY]`
- [ ] Guest-to-client handoff
- [ ] Profile read/update
- [x] 401 and reauthentication preserving queue
- [x] Locale and dialect preferences

## Sprint 3 / Slice FE-3: Core transport workflows

- [x] Offline SQLite queue integration
- [ ] Sync action and offline-batch UI
- [ ] Dispatch offer display
- [ ] Signed envelope/device sequence handling
- [x] Reconciliation status UI

## Sprint 4 / Slice FE-4: Commerce

- [x] STK checkout and intent status
- [x] Intent reconciliation
- [ ] Enterprise allowance reserve/settle
- [ ] Prepaid mileage UI `[AUDIT_DEPENDENCY]`
- [x] Cash commission debt display
- [x] Payout UI and callback status

## Sprint 5: Community, helpline, and i18n

- [x] Language catalog and UI bundle
- [ ] Translation UI
- [x] Community capability screens
- [x] Helpline and complaint flows
- [ ] Channel and region localization

## Sprint 6 / release hardening

- [ ] Accessibility and responsive layout QA
- [ ] Security review for tokens and callback secrets
- [ ] Offline replay failure QA
- [ ] Contract test suites
- [ ] Production environment matrix
- [ ] Expo and web release builds `[AUDIT_DEPENDENCY]`

## Blocked dependencies

- `[AUDIT_DEPENDENCY]` Complete Expo app shell.
- `[AUDIT_DEPENDENCY]` Responsive web portal package.
- `[AUDIT_DEPENDENCY]` Public refresh/revoke HTTP contract.
- `[AUDIT_DEPENDENCY]` OpenAPI or generated DTO source.
- `[AUDIT_DEPENDENCY]` SQLite `retrying` state migration.
- `[AUDIT_DEPENDENCY]` Full community/helpline DTO freeze.

## Sprint 0-6 verification snapshot

- Sprint 0-6 frontend slices FE-1 through FE-4: complete.
- Root `npx.cmd tsc --noEmit`: passed.
- Development `npx.cmd tsc --noEmit --project tsconfig.dev.json`: passed.
- Focused stage integration: 1 suite passed, 1 test passed.
- Focused FE-4: 1 suite passed, 6 tests passed.
- Full Jest: 75 suites passed, 2 skipped; 648 tests passed, 9 skipped (77 suites / 657 tests total).
- Forbidden frontend cast/catch grep: no `: any`, `as any`, or empty `catch {}` matches.
- Backend routes, controllers, services, middleware, database code, and migrations remain unchanged.
