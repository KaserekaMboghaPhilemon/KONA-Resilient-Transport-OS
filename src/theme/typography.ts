export const typography = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '700' as const },
  heading: { fontSize: 24, lineHeight: 30, fontWeight: '700' as const },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' as const },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
  mono: { fontFamily: 'System', fontVariant: ['tabular-nums'] as ['tabular-nums'] },
} as const;
