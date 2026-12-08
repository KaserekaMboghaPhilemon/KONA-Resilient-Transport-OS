import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { BentoGrid } from '../../components/bento/BentoGrid';
import { BentoTile } from '../../components/bento/BentoTile';
import { RoleHeroCard } from '../../components/bento/RoleHeroCard';
import { ConnectivityBanner } from '../../components/feedback/ConnectivityBanner';
import { OutboxStatusCard } from '../../components/feedback/OutboxStatusCard';
import { KButton, KSkeleton, KStateView } from '../../components/ui/primitives';
import { MoneyText, StatusPill, type FinancialStatus } from '../../components/financial/primitives';

export type DriverHubDisplayState =
  | 'loading'
  | 'empty'
  | 'offline'
  | 'error'
  | 'success';

export interface DriverFinancialSummary {
  grossFareMinor: number;
  platformCommissionMinor: number;
  netPayableMinor: number;
  openCashCommissionDebtMinor: number;
  payoutStatus: FinancialStatus;
  currency?: string;
}

export interface DriverHubProps {
  shiftOnline: boolean;
  onShiftToggle: () => void;
  dispatchTitle?: string;
  dispatchSubtitle?: string;
  dispatchAvailable?: boolean;
  displayState?: DriverHubDisplayState;
  isOffline?: boolean;
  offlineQueuedCount?: number;
  errorMessage?: string;
  finances: DriverFinancialSummary;
  onRefreshOutbox?: () => void;
  testID?: string;
}

export function DriverHubScreen({
  shiftOnline,
  onShiftToggle,
  dispatchTitle = 'No active dispatch',
  dispatchSubtitle = 'Live dispatch details require a verified route.',
  dispatchAvailable = false,
  displayState = 'success',
  isOffline = false,
  offlineQueuedCount = 0,
  errorMessage,
  finances,
  onRefreshOutbox,
  testID,
}: DriverHubProps) {
  const { theme } = useTheme();
  if (displayState === 'loading') {
    return (
      <View testID={testID} style={{ padding: spacing.x4 }}>
        <KSkeleton height={176} testID={`${testID}-skeleton`} />
      </View>
    );
  }
  if (displayState === 'empty' || displayState === 'error') {
    return (
      <View testID={testID}>
        <KStateView
          state={displayState}
          title={displayState === 'empty' ? 'No shift activity' : 'Driver hub unavailable'}
          description={displayState === 'error' ? errorMessage : 'Go online when a shift is ready.'}
          onRetry={onRefreshOutbox}
        />
      </View>
    );
  }

  const currency = finances.currency ?? 'KES';
  return (
    <View
      testID={testID}
      style={{
        backgroundColor: theme.canvas,
        paddingHorizontal: spacing.x3,
        paddingTop: spacing.x6,
        paddingBottom: spacing.x3,
      }}
    >
      {isOffline ? (
        <View style={{ marginBottom: spacing.x3 }}>
          <ConnectivityBanner
            isOffline
            queuedCount={offlineQueuedCount}
            onRefresh={onRefreshOutbox}
            testID={`${testID}-connectivity`}
          />
        </View>
      ) : null}
      {displayState === 'offline' ? (
        <View style={{ marginBottom: spacing.x3 }}>
          <OutboxStatusCard
            state="offline"
            pendingCount={offlineQueuedCount}
            testID={`${testID}-outbox`}
          />
        </View>
      ) : null}
      <RoleHeroCard
        role="driver"
        title={shiftOnline ? 'Shift online' : 'Shift offline'}
        subtitle={dispatchAvailable ? dispatchTitle : 'No verified live dispatch'}
        status={<StatusPill status={shiftOnline ? 'succeeded' : 'queued'} />}
        action={
          <KButton
            label={shiftOnline ? 'Go offline' : 'Go online'}
            onPress={onShiftToggle}
            tone={shiftOnline ? 'secondary' : 'primary'}
            testID={`${testID}-shift-toggle`}
          />
        }
        testID={`${testID}-hero`}
      />
      {dispatchAvailable ? (
        <View style={{ marginTop: spacing.x3 }}>
          <BentoTile
            title={dispatchTitle}
            subtitle={dispatchSubtitle}
            testID={`${testID}-dispatch`}
            span={2}
          />
        </View>
      ) : null}
      <View style={{ marginTop: spacing.x3 }}>
        <BentoGrid testID={`${testID}-financials`}>
          <BentoTile
            title="Gross Fare"
            subtitle={<MoneyText value={finances.grossFareMinor} currency={currency} testID={`${testID}-gross`} />}
            testID={`${testID}-gross-tile`}
          />
          <BentoTile
            title="Platform Commission"
            subtitle={<MoneyText value={finances.platformCommissionMinor} currency={currency} testID={`${testID}-commission`} />}
            testID={`${testID}-commission-tile`}
          />
          <BentoTile
            title="Net Payable"
            subtitle={<MoneyText value={finances.netPayableMinor} currency={currency} testID={`${testID}-net`} />}
            testID={`${testID}-net-tile`}
          />
          <BentoTile
            title="Open Cash Commission Debt"
            subtitle={<MoneyText value={finances.openCashCommissionDebtMinor} currency={currency} testID={`${testID}-debt`} />}
            testID={`${testID}-debt-tile`}
          />
          <BentoTile
            title="B2C Payout Status"
            subtitle={<StatusPill status={finances.payoutStatus} testID={`${testID}-payout-status`} />}
            testID={`${testID}-payout-tile`}
          />
        </BentoGrid>
      </View>
      {displayState === 'success' ? (
        <Text testID={`${testID}-success`} style={[typography.caption, { color: theme.success, marginTop: spacing.x3 }]}>
          Success
        </Text>
      ) : null}
    </View>
  );
}
