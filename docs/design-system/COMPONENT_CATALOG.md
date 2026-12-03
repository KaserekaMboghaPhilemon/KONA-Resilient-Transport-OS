# Component Catalog

## Foundation components

- `AppShell`, `Screen`, `Surface`, `Card`, `Divider`
- `PrimaryButton` (52-56dp), `SecondaryButton`, `IconButton` (48x48dp minimum)
- `TextField`, `SelectField`, `SearchField`, `PhoneField`
- `StatusBadge`, `Alert`, `Toast`
- `Skeleton`, `EmptyState`, `OfflineQueuedState`, `ErrorState`, `SuccessState`
- `LanguagePicker`, `CountryFlag`, `LocaleBadge`
- `IdempotencyActionButton` for retry-safe mutations

## Baseline UI states

Every data surface must implement:

1. `loading skeleton`
2. `empty`
3. `offline/queued`
4. `error`
5. `success`

Loading must reserve layout height. Empty states explain the next action. Offline states preserve queued mutations and expose retry/reconciliation status. Errors use normalized UI error codes and never expose raw exception strings. Success is explicit and non-blocking.
