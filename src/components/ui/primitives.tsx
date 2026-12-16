import React, { type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { webMotionStyle } from '../../theme/motion';

export interface KButtonProps {
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'secondary';
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function KButton({
  label,
  onPress,
  tone = 'primary',
  disabled = false,
  loading = false,
  accessibilityLabel,
  style,
  testID,
}: KButtonProps) {
  const { theme } = useTheme();
  const isPrimary = tone === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        {
          minHeight: isPrimary
            ? touchTargets.primaryMin
            : touchTargets.minimum,
          maxHeight: isPrimary ? touchTargets.primaryMax : undefined,
          minWidth: touchTargets.minimum,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: isPrimary ? theme.primary : theme.borderStrong,
          backgroundColor: isPrimary
            ? pressed
              ? theme.primaryPressed
              : theme.primary
            : theme.surface,
          paddingHorizontal: spacing.x4,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          opacity: disabled || loading ? 0.65 : 1,
          ...webMotionStyle(theme.motionEnabled),
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={isPrimary ? theme.textInverse : theme.primary}
        />
      ) : (
        <Text
          style={[
            typography.label,
            {
              color: isPrimary ? theme.textInverse : theme.textPrimary,
            },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export interface KCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  onLayout?: (event: LayoutChangeEvent) => void;
}

export function KCard({ children, style, testID, onLayout }: KCardProps) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      onLayout={onLayout}
      style={[
        {
          backgroundColor: theme.surface,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.border,
          padding: spacing.x4,
          ...webMotionStyle(theme.motionEnabled),
          ...(theme.shadow === 'subtle'
            ? {
                shadowColor: '#52635F',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.08,
                shadowRadius: 8,
                elevation: 2,
              }
            : {}),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface KBadgeProps {
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  icon?: string;
  style?: StyleProp<ViewStyle>;
}

export function KBadge({
  label,
  tone = 'neutral',
  icon,
  style,
}: KBadgeProps) {
  const { theme } = useTheme();
  const colors = {
    neutral: theme.textPrimary,
    success: theme.success,
    warning: theme.warning,
    danger: theme.danger,
    info: theme.info,
  };
  const color = colors[tone];
  return (
    <View
      accessibilityLabel={`${icon ? `${icon} ` : ''}${label}`}
      style={[
        {
          minHeight: touchTargets.minimum,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: color,
          paddingHorizontal: spacing.x3,
          paddingVertical: spacing.x2,
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      {icon ? (
        <Text style={{ color, marginRight: spacing.x1 }} accessibilityElementsHidden>
          {icon}
        </Text>
      ) : null}
      <Text style={[typography.label, { color }]}>{label}</Text>
    </View>
  );
}

export function KDivider() {
  const { theme } = useTheme();
  return (
    <View
      style={{
        height: 1,
        backgroundColor: theme.border,
        width: '100%',
      }}
    />
  );
}

export interface KSkeletonProps {
  height?: number;
  width?: number | `${number}%`;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function KSkeleton({
  height = spacing.x6,
  width = '100%',
  style,
  testID,
}: KSkeletonProps) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityLabel="Loading"
      style={[
        {
          height,
          width,
          borderRadius: radii.md,
          backgroundColor: theme.border,
          overflow: 'hidden',
        },
        style,
      ]}
    />
  );
}

export type KState = 'loading' | 'empty' | 'offline' | 'error' | 'success';

export interface KEmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

export function KEmptyState({
  title,
  description,
  actionLabel,
  onAction,
  testID,
}: KEmptyStateProps) {
  const { theme } = useTheme();
  return (
    <View testID={testID} accessibilityRole="summary" style={{ alignItems: 'center', padding: spacing.x6 }}>
      <Text style={[typography.title, { color: theme.textPrimary, textAlign: 'center' }]}>
        {title}
      </Text>
      {description ? (
        <Text
          style={[
            typography.body,
            { color: theme.textSecondary, textAlign: 'center', marginTop: spacing.x2 },
          ]}
        >
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View style={{ marginTop: spacing.x4 }}>
          <KButton label={actionLabel} onPress={onAction} tone="secondary" />
        </View>
      ) : null}
    </View>
  );
}

export interface KStateViewProps {
  state: KState;
  title?: string;
  description?: string;
  onRetry?: () => void;
  children?: ReactNode;
  testID?: string;
}

export function KStateView({
  state,
  title,
  description,
  onRetry,
  children,
  testID,
}: KStateViewProps) {
  const { theme } = useTheme();
  if (state === 'loading') {
    return (
      <View testID={testID} accessibilityLabel="Loading">
        <KSkeleton testID={`${testID}-skeleton`} />
      </View>
    );
  }
  if (state === 'empty') {
    return (
      <KEmptyState
        testID={testID}
        title={title ?? 'Nothing here yet'}
        description={description}
        actionLabel={onRetry ? 'Retry' : undefined}
        onAction={onRetry}
      />
    );
  }
  if (state === 'offline') {
    return (
      <KCard testID={testID}>
        <Text style={[typography.title, { color: theme.warning }]}>Offline / queued</Text>
        {description ? (
          <Text style={[typography.body, { color: theme.textSecondary, marginTop: spacing.x2 }]}>
            {description}
          </Text>
        ) : null}
      </KCard>
    );
  }
  if (state === 'error') {
    return (
      <KCard testID={testID}>
        <Text style={[typography.title, { color: theme.danger }]}>Error</Text>
        {description ? (
          <Text style={[typography.body, { color: theme.textSecondary, marginTop: spacing.x2 }]}>
            {description}
          </Text>
        ) : null}
        {onRetry ? (
          <View style={{ marginTop: spacing.x4 }}>
            <KButton label="Try again" onPress={onRetry} tone="secondary" />
          </View>
        ) : null}
      </KCard>
    );
  }
  return (
    <KCard testID={testID}>
      <Text style={[typography.title, { color: theme.success }]}>Success</Text>
      {description ? (
        <Text style={[typography.body, { color: theme.textSecondary, marginTop: spacing.x2 }]}>
          {description}
        </Text>
      ) : null}
      {children}
    </KCard>
  );
}
