import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type { PaymentIntent, PaymentCheckoutRail } from '../../client/types';
import { AmountRow, StatusPill } from '../../components/financial/primitives';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface PaymentReceiptCardProps {
  intent: PaymentIntent;
  rail?: PaymentCheckoutRail;
  testID?: string;
}

export function PaymentReceiptCard({
  intent,
  rail,
  testID,
}: PaymentReceiptCardProps) {
  const { theme } = useTheme();
  const status =
    intent.status === 'succeeded'
      ? 'succeeded'
      : intent.status === 'pending_provider'
        ? 'pending'
        : intent.status === 'failed'
          ? 'failed'
          : 'initiated';
  return (
    <View
      testID={testID}
      accessibilityRole="summary"
      style={{
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: 12,
        backgroundColor: theme.surface,
        padding: spacing.x4,
      }}
    >
      <Text style={[typography.title, { color: theme.textPrimary }]}>
        Payment receipt
      </Text>
      <View style={{ marginTop: spacing.x3 }}>
        <StatusPill status={status} testID={`${testID}-status`} />
      </View>
      <AmountRow
        label="Amount"
        value={intent.amount_minor}
        currency={intent.currency}
        emphasis="primary"
        testID={`${testID}-amount`}
      />
      {intent.provider_receipt_number ? (
        <Text
          testID={`${testID}-receipt-number`}
          style={[
            typography.mono,
            {
              color: theme.textSecondary,
              marginTop: spacing.x2,
              fontVariant: ['tabular-nums'],
            },
          ]}
        >
          Receipt {intent.provider_receipt_number}
        </Text>
      ) : null}
      {rail ? (
        <Text
          testID={`${testID}-rail`}
          style={[typography.caption, { color: theme.textSecondary, marginTop: spacing.x2 }]}
        >
          Rail: {rail}
        </Text>
      ) : null}
    </View>
  );
}
