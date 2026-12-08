import React, { useState } from 'react';
import { Modal, Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type {
  PaymentCheckoutLifecycle,
  PaymentCheckoutRail,
  PaymentIntent,
} from '../../client/types';
import { KButton, KStateView } from '../../components/ui/primitives';
import { radii, spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { PaymentRailSelector } from './PaymentRailSelector';
import { PaymentReceiptCard } from './PaymentReceiptCard';
import { webMotionStyle } from '../../theme/motion';

export interface MultiRailCheckoutModalProps {
  visible: boolean;
  lifecycle: PaymentCheckoutLifecycle;
  intent?: PaymentIntent | null;
  error?: string | null;
  onClose: () => void;
  onSubmit: (rail: PaymentCheckoutRail, phone?: string) => void;
  onReconcile?: () => void;
  testID?: string;
}

export function MultiRailCheckoutModal({
  visible,
  lifecycle,
  intent,
  error,
  onClose,
  onSubmit,
  onReconcile,
  testID,
}: MultiRailCheckoutModalProps) {
  const { theme } = useTheme();
  const [rail, setRail] = useState<PaymentCheckoutRail>('mpesa_stk');
  const [phone, setPhone] = useState('');

  return (
    <Modal
      visible={visible}
      transparent
      animationType={theme.preferences.reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
    >
      <View
        testID={testID}
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: 'rgba(21,28,32,0.72)',
        }}
      >
        <View
          style={{
            backgroundColor: theme.surface,
            borderTopLeftRadius: radii.xl,
            borderTopRightRadius: radii.xl,
            borderWidth: 1,
            borderColor: theme.border,
            padding: spacing.x4,
            ...webMotionStyle(theme.motionEnabled),
          }}
        >
          <Text style={[typography.heading, { color: theme.textPrimary }]}>
            Payment
          </Text>
          <View style={{ marginTop: spacing.x3 }}>
            {lifecycle === 'idle' ||
            lifecycle === 'validating' ||
            lifecycle === 'submitting' ||
            lifecycle === 'failed' ? (
              <PaymentRailSelector
                rail={rail}
                onRailChange={setRail}
                phone={phone}
                onPhoneChange={setPhone}
                testID={`${testID}-rails`}
              />
            ) : null}

            {lifecycle === 'awaiting_provider_confirmation' ? (
              <KStateView
                state="offline"
                title="Awaiting provider confirmation"
                description="Provider prompt sent. Reconcile status before submitting again."
              />
            ) : null}

            {lifecycle === 'timed_out_reconciling' ? (
              <KStateView
                state="error"
                title="Timeout; reconciliation required"
                description={error ?? 'Check provider status before retrying.'}
              />
            ) : null}

            {lifecycle === 'queued_offline' ? (
              <KStateView
                state="offline"
                title="Queued safely"
                description="No payment mutation was replayed without reconciliation."
              />
            ) : null}

            {intent && (
              lifecycle === 'settled' ||
              lifecycle === 'payment_secured'
            ) ? (
              <PaymentReceiptCard
                intent={intent}
                rail={rail}
                testID={`${testID}-receipt`}
              />
            ) : null}

            {error &&
            lifecycle !== 'timed_out_reconciling' &&
            lifecycle !== 'failed' ? (
              <Text style={[typography.caption, { color: theme.danger, marginTop: spacing.x2 }]}>
                {error}
              </Text>
            ) : null}
          </View>

          {lifecycle === 'timed_out_reconciling' ? (
            <View style={{ marginTop: spacing.x4 }}>
              <KButton
                label="Check status"
                onPress={() => onReconcile?.()}
                tone="primary"
                testID={`${testID}-reconcile`}
              />
            </View>
          ) : lifecycle === 'settled' ||
            lifecycle === 'payment_secured' ? (
            <View style={{ marginTop: spacing.x4 }}>
              <KButton label="Done" onPress={onClose} tone="secondary" testID={`${testID}-done`} />
            </View>
          ) : (
            <View style={{ marginTop: spacing.x4 }}>
              <KButton
                label={rail === 'cash' ? 'Continue with cash' : 'Submit payment'}
                onPress={() => onSubmit(rail, rail === 'mpesa_stk' ? phone : undefined)}
                loading={lifecycle === 'submitting' || lifecycle === 'validating'}
                disabled={rail === 'mpesa_stk' && !/^\+[1-9]\d{7,14}$/.test(phone)}
                testID={`${testID}-submit`}
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
