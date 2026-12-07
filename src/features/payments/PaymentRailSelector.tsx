import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type { PaymentCheckoutRail } from '../../client/types';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { validateMobileMoneyPhone } from './paymentCheckoutService';

export interface PaymentRailSelectorProps {
  rail: PaymentCheckoutRail;
  onRailChange: (rail: PaymentCheckoutRail) => void;
  phone?: string;
  onPhoneChange?: (phone: string) => void;
  testID?: string;
}

export function PaymentRailSelector({
  rail,
  onRailChange,
  phone = '',
  onPhoneChange,
  testID,
}: PaymentRailSelectorProps) {
  const { theme } = useTheme();
  const phoneError =
    rail === 'mpesa_stk'
      ? validateMobileMoneyPhone(phone)
      : null;

  return (
    <View testID={testID}>
      {(['mpesa_stk', 'cash'] as PaymentCheckoutRail[]).map((option) => {
        const selected = rail === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={
              option === 'mpesa_stk'
                ? 'M-Pesa mobile money'
                : 'Cash'
            }
            onPress={() => onRailChange(option)}
            testID={`${testID}-${option}`}
            style={{
              minHeight: touchTargets.minimum,
              borderWidth: 1,
              borderColor: selected ? theme.primary : theme.border,
              borderRadius: radii.md,
              backgroundColor: selected ? theme.surfaceRaised : theme.surface,
              padding: spacing.x3,
              marginBottom: spacing.x2,
            }}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              {option === 'mpesa_stk' ? 'M-Pesa STK Push' : 'Cash'}
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              {option === 'mpesa_stk'
                ? 'Mobile-money confirmation'
                : 'Trip completion; no provider charge'}
            </Text>
          </Pressable>
        );
      })}

      {rail === 'mpesa_stk' ? (
        <View style={{ marginTop: spacing.x2 }}>
          <Text style={[typography.label, { color: theme.textSecondary }]}>
            Mobile money phone
          </Text>
          <TextInput
            value={phone}
            onChangeText={onPhoneChange}
            keyboardType="phone-pad"
            accessibilityLabel="M-Pesa phone number"
            testID={`${testID}-phone`}
            placeholder="+254..."
            placeholderTextColor={theme.textSecondary}
            style={{
              minHeight: touchTargets.minimum,
              marginTop: spacing.x1,
              borderWidth: 1,
              borderColor: phoneError ? theme.danger : theme.borderStrong,
              borderRadius: radii.md,
              color: theme.textPrimary,
              backgroundColor: theme.surfaceRaised,
              paddingHorizontal: spacing.x3,
            }}
          />
          {phoneError ? (
            <Text
              testID={`${testID}-phone-error`}
              style={[typography.caption, { color: theme.danger, marginTop: spacing.x1 }]}
            >
              {phoneError}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
