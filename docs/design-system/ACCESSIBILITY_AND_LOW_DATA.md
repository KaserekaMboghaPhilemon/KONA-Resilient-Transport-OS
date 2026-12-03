# Accessibility and Low-Data Specification

## Accessibility

- Minimum interactive target: `48x48dp`.
- Primary CTA: `52–56dp`.
- Visible keyboard/focus and screen-reader focus indicators.
- Do not convey payment or trip state by color alone.
- Every icon-only control has an accessible label.
- Dynamic prices and counters use `tabular-nums`.
- Respect system text scaling and reduced-motion preferences.
- High-contrast mode strengthens border and text differentiation.

## Low-data mode

- Omit hero imagery and nonessential shadows/animations.
- Use system fonts and cached/local UI bundles.
- Prefer compact list and status layouts.
- Bundle updates may use ETag/revalidation from i18n routes.
- Offline queue actions remain visible and usable.

## DisplayPreferences

Theme, contrast, motion, and data mode are shared and synchronized with platform-native stores. Backend values are not the source of truth for device display preferences.
