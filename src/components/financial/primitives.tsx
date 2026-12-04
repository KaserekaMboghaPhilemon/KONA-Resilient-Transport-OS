import React from 'react';
import {
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface MoneyTextProps {
  value: string | number;
  currency?: string;
  emphasis?: 'primary' | 'secondary';
  style?: StyleProp<TextStyle>;
  testID?: string;
}

export function MoneyText({
  value,
  currency,
  emphasis = 'primary',
  style,
  testID,
}: MoneyTextProps) {
  const { theme } = useTheme();
  const displayed = currency ? `${currency} ${value}` : String(value);
  return (
    <Text
      testID={testID}
      accessibilityLabel={displayed}
      style={[
        typography.title,
        typography.mono,
        {
          color:
            emphasis === 'primary' ? theme.textPrimary : theme.textSecondary,
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}
    >
      {displayed}
    </Text>
  );
}

export type FinancialStatus =
  | 'initiated'
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'timed_out'
  | 'reversed'
  | 'queued'
  | 'success';

export interface StatusPillProps {
  status: FinancialStatus;
  label?: string;
  testID?: string;
}

const STATUS_META: Record<
  FinancialStatus,
  { icon: string; label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }
> = {
  initiated: { icon: '○', label: 'Initiated', tone: 'neutral' },
  pending: { icon: '◷', label: 'Pending', tone: 'info' },
  succeeded: { icon: '✓', label: 'Succeeded', tone: 'success' },
  failed: { icon: '×', label: 'Failed', tone: 'danger' },
  timed_out: { icon: '⌛', label: 'Timed out', tone: 'warning' },
  reversed: { icon: '↩', label: 'Reversed', tone: 'warning' },
  queued: { icon: '≡', label: 'Offline / queued', tone: 'warning' },
  success: { icon: '✓', label: 'Success', tone: 'success' },
};

export function StatusPill({ status, label, testID }: StatusPillProps) {
  const { theme } = useTheme();
  const meta = STATUS_META[status];
  const text = label ?? meta.label;
  const color =
    meta.tone === 'success'
      ? theme.success
      : meta.tone === 'warning'
        ? theme.warning
        : meta.tone === 'danger'
          ? theme.danger
          : meta.tone === 'info'
            ? theme.info
            : theme.textPrimary;
  return (
    <View
      testID={testID}
      accessibilityLabel={`${meta.icon} ${text}`}
      style={{
        minHeight: touchTargets.minimum,
        borderWidth: 1,
        borderColor: color,
        borderRadius: radii.pill,
        paddingHorizontal: spacing.x3,
        paddingVertical: spacing.x2,
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
      }}
    >
      <Text
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={{ color, marginRight: spacing.x1 }}
      >
        {meta.icon}
      </Text>
      <Text style={[typography.label, { color }]}>{text}</Text>
    </View>
  );
}

export interface AmountRowProps {
  label: string;
  value: string | number;
  currency?: string;
  emphasis?: 'primary' | 'secondary';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function AmountRow({
  label,
  value,
  currency,
  emphasis = 'secondary',
  style,
  testID,
}: AmountRowProps) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      style={[
        {
          minHeight: touchTargets.minimum,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.x3,
        },
        style,
      ]}
    >
      <Text style={[typography.body, { color: theme.textSecondary, flexShrink: 1 }]}>
        {label}
      </Text>
      <MoneyText value={value} currency={currency} emphasis={emphasis} />
    </View>
  );
}

export interface FinancialSummaryProps {
  title: string;
  rows: Array<Omit<AmountRowProps, 'style' | 'testID'>>;
  status?: FinancialStatus;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function FinancialSummary({
  title,
  rows,
  status,
  style,
  testID,
}: FinancialSummaryProps) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="summary"
      style={[
        {
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.border,
          backgroundColor: theme.surface,
          padding: spacing.x4,
        },
        style,
      ]}
    >
      <Text style={[typography.title, { color: theme.textPrimary }]}>{title}</Text>
      {status ? (
        <View style={{ marginTop: spacing.x3 }}>
          <StatusPill status={status} />
        </View>
      ) : null}
      <View style={{ marginTop: spacing.x3 }}>
        {rows.map((row) => (
          <AmountRow key={row.label} {...row} />
        ))}
      </View>
    </View>
  );
}
