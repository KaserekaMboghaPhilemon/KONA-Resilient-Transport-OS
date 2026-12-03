# KONA Frontend Execution Tracker

## Sprint 0: Contract freeze and architecture

- [x] Baseline route audit reviewed
- [x] Shared endpoint registry created
- [x] Shared Core types/endpoints/idempotency/errors created
- [ ] Mobile and web implementation shells confirmed
- [ ] Auth/guest flow confirmed
- [ ] OpenAPI or equivalent DTO source decision
- [ ] Expo app shell and responsive web package split confirmed

## Sprint 1 / Slice FE-1: Foundation

- [x] Shared Core types and error normalizer
- [x] Central endpoint constants
- [x] Idempotency utilities
- [x] Design tokens and component/accessibility specs
- [ ] API client and bearer adapter
- [ ] Mobile secure-store adapter

## Sprint 2 / Slice FE-2: Guest and account journeys

- [ ] Guest session UI
- [ ] Guest-to-client handoff
- [ ] Profile read/update
- [ ] 401 and reauthentication preserving queue
- [ ] Locale and dialect preferences

## Sprint 3 / Slice FE-3: Core transport workflows

- [ ] Offline SQLite queue integration
- [ ] Sync action and offline-batch UI
- [ ] Dispatch offer display
- [ ] Signed envelope/device sequence handling
- [ ] Reconciliation status UI

## Sprint 4 / Slice FE-4: Commerce

- [ ] STK checkout and intent status
- [ ] Intent reconciliation
- [ ] Enterprise allowance reserve/settle
- [ ] Prepaid mileage UI `[AUDIT_DEPENDENCY]`
- [ ] Cash commission debt display
- [ ] Payout UI and callback status

## Sprint 5: Community, helpline, and i18n

- [ ] Language catalog and UI bundle
- [ ] Translation UI
- [ ] Community capability screens
- [ ] Helpline and complaint flows
- [ ] Channel and region localization

## Sprint 6 / release hardening

- [ ] Accessibility and responsive layout QA
- [ ] Security review for tokens and callback secrets
- [ ] Offline replay failure QA
- [ ] Contract test suites
- [ ] Production environment matrix
- [ ] Expo and web release builds

## Blocked dependencies

- `[AUDIT_DEPENDENCY]` Complete Expo app shell.
- `[AUDIT_DEPENDENCY]` Responsive web portal package.
- `[AUDIT_DEPENDENCY]` Public refresh/revoke HTTP contract.
- `[AUDIT_DEPENDENCY]` OpenAPI or generated DTO source.
- `[AUDIT_DEPENDENCY]` SQLite `retrying` state migration.
- `[AUDIT_DEPENDENCY]` Full community/helpline DTO freeze.
