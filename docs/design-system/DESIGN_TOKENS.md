# KONA Design Tokens

## Modes

| Mode | Surface rule |
|---|---|
| Light | Neutral paper surfaces, deep slate text, reserved green for operational success |
| Dark | Elevated slate surfaces; canvas is never `#000000` |
| Low-Data / High-Contrast | Reduced imagery, stronger borders, more concise copy, system fonts |

Dark mode uses an elevated slate hierarchy rather than pure black. Recommended implementation tokens are semantic names; no screen should depend on raw hex values.

## Semantic tokens

- `color.canvas`: light neutral / elevated slate dark.
- `color.surface`, `surfaceRaised`, `surfacePressed`.
- `color.textPrimary`, `textSecondary`, `textInverse`.
- `color.border`, `borderStrong`, `focusRing`.
- `color.success`, `warning`, `danger`, `info`.
- `space.x1` through `space.x12`.
- `radius.sm/md/lg/pill`.
- `shadow.none/sm/md/lg`; reduced or omitted in low-data mode.
- `motion.instant/fast/standard/reduced`.
- `type.display`, `heading`, `title`, `body`, `caption`, `mono`.

## Typography and density

- Use `tabular-nums` for fares, balances, timers, sequences, and ledger values.
- Primary actions use `52–56dp` height.
- All interactive targets are at least `48x48dp`.
- Low-data mode uses system fonts and avoids remote decorative assets.
- Text contrast must support high-contrast preference.

## DisplayPreferences

Shared Core uses a `DisplayPreferences` model with theme (`light|dark|system`), contrast (`standard|high`), motion (`normal|reduced`), data mode (`standard|low_data`), and optional locale/dialect fields.
