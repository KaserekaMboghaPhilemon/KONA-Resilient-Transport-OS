import React, { type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { KCard } from '../ui/primitives';
import { webMotionStyle } from '../../theme/motion';

export interface RoleHeroCardProps {
  role: 'passenger' | 'driver';
  title: string;
  subtitle?: string;
  status?: ReactNode;
  action?: ReactNode;
  testID?: string;
}

export function RoleHeroCard({
  role,
  title,
  subtitle,
  status,
  action,
  testID,
}: RoleHeroCardProps) {
  const { theme } = useTheme();
  return (
    <KCard testID={testID} style={{ minHeight: 176 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: spacing.x3,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[
              typography.caption,
              {
                color: theme.textSecondary,
                ...webMotionStyle(theme.motionEnabled),
              },
            ]}
          >
            {role === 'passenger' ? 'Passenger hub' : 'Driver hub'}
          </Text>
          <Text
            testID={`${testID}-title`}
            style={[
              typography.heading,
              {
                color: theme.textPrimary,
                marginTop: spacing.x1,
                ...webMotionStyle(theme.motionEnabled),
              },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                typography.body,
                {
                  color: theme.textSecondary,
                  marginTop: spacing.x2,
                  ...webMotionStyle(theme.motionEnabled),
                },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {status ? <View style={{ alignItems: 'flex-end' }}>{status}</View> : null}
      </View>
      {action ? (
        <View style={{ marginTop: spacing.x4 }}>{action}</View>
      ) : null}
    </KCard>
  );
}
