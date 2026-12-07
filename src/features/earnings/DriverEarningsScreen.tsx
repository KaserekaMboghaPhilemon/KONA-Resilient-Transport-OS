import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type {
  DriverEarningsSummary,
  DriverPayoutRequest,
} from '../../client/types';
import { AmountRow, StatusPill } from '../../components/financial/primitives';
import { KButton, KEmptyState, KSkeleton } from '../../components/ui/primitives';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface DriverEarningsScreenProps {
  summary: DriverEarningsSummary | null;
  payoutHistory?: DriverPayoutRequest[];
  loading?: boolean;
  offline?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onWithdraw?: () => void;
  testID?: string;
}

export function DriverEarningsScreen({
  summary,
  payoutHistory = [],
  loading = false,
  offline = false,
  error,
  onRetry,
  onWithdraw,
  testID,
}: DriverEarningsScreenProps) {
  const { theme } = useTheme();
  if (loading) {
    return (
      <View testID={testID}>
        <KSkeleton testID={`${testID}-loading`} height={72} />
        <View style={{ height: spacing.x3 }} />
        <KSkeleton height={72} />
      </View>
    );
  }
  if (!summary) {
    return (
      <KEmptyState
        testID={`${testID}-empty`}
        title="No earnings yet"
        description="Completed trips will appear here."
        actionLabel={onRetry ? 'Retry' : undefined}
        onAction={onRetry}
      />
    );
  }

  const currency = summary.currency;
  return (
    <View testID={testID}>
      {offline ? (
        <Text
          testID={`${testID}-offline`}
          style={[typography.caption, { color: theme.warning, marginBottom: spacing.x3 }]}
        >
          Offline / queued
        </Text>
      ) : null}
      {error ? (
        <View testID={`${testID}-error`} style={{ marginBottom: spacing.x3 }}>
          <Text style={[typography.body, { color: theme.danger }]}>{error}</Text>
          {onRetry ? (
            <View style={{ marginTop: spacing.x2 }}>
              <KButton label="Try again" onPress={onRetry} tone="secondary" />
            </View>
          ) : null}
        </View>
      ) : null}

      <AmountRow
        label="Gross Fare"
        value={summary.gross_fare_minor}
        currency={currency}
        emphasis="primary"
        testID={`${testID}-gross-fare`}
      />
      <AmountRow
        label="Platform Commission"
        value={summary.platform_commission_minor}
        currency={currency}
        emphasis="secondary"
        testID={`${testID}-commission`}
      />
      <AmountRow
        label="Net Payable"
        value={summary.net_payable_minor}
        currency={currency}
        emphasis="primary"
        testID={`${testID}-net-payable`}
      />
      <AmountRow
        label="Open Cash Commission Debt"
        value={summary.open_cash_commission_debt_minor}
        currency={currency}
        emphasis="primary"
        testID={`${testID}-cash-debt`}
      />

      <View style={{ marginTop: spacing.x4 }}>
        <Text style={[typography.title, { color: theme.textPrimary }]}>
          B2C Payouts
        </Text>
        {payoutHistory.length === 0 ? (
          <Text
            testID={`${testID}-payout-empty`}
            style={[typography.caption, { color: theme.textSecondary, marginTop: spacing.x2 }]}
          >
            No payout history available.
          </Text>
        ) : (
          payoutHistory.map((payout) => (
            <View
              key={payout.payout_id}
              testID={`${testID}-payout-${payout.payout_id}`}
              style={{ marginTop: spacing.x3 }}
            >
              <AmountRow
                label={payout.payout_id}
                value={payout.amount_minor}
                currency={payout.currency}
                testID={`${testID}-payout-amount-${payout.payout_id}`}
              />
              <StatusPill
                status={
                  payout.status === 'initiated'
                    ? 'initiated'
                    : payout.status === 'pending_provider'
                      ? 'pending'
                      : payout.status
                }
              />
            </View>
          ))
        )}
        {onWithdraw ? (
          <View style={{ marginTop: spacing.x4 }}>
            <KButton
              label="Withdraw"
              onPress={onWithdraw}
              disabled={summary.open_cash_commission_debt_minor > 0}
              testID={`${testID}-withdraw`}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}
