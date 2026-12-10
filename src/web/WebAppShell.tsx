import React, { useState } from 'react';
import { Dimensions, Pressable, ScrollView, Text, View } from 'react-native';
import { ThemeProvider } from '../theme/ThemeProvider';
import { useTheme } from '../hooks/useTheme';
import type { DisplayPreferences } from '../client/types';
import { radii, spacing, touchTargets } from '../theme/spacing';
import { typography } from '../theme/typography';
import { webMotionStyle } from '../theme/motion';

export type WebNavigationItem =
  | 'passenger'
  | 'driver'
  | 'admin'
  | 'language'
  | 'payments'
  | 'earnings'
  | 'community'
  | 'helpline';

export interface WebAppShellProps {
  preferences: DisplayPreferences;
  onPreferencesChange: (preferences: DisplayPreferences) => void;
  initialSection?: WebNavigationItem;
  offline?: boolean;
  onOfflineChange?: (offline: boolean) => void;
  children?: (
    section: WebNavigationItem,
    navigateToSection: (section: WebNavigationItem) => void,
  ) => React.ReactNode;
  testID?: string;
}

const NAV_ITEMS: Array<{ id: WebNavigationItem; label: string }> = [
  { id: 'passenger', label: 'Passenger Hub' },
  { id: 'driver', label: 'Driver Hub' },
  { id: 'admin', label: 'Admin Dashboard' },
  { id: 'language', label: 'Language' },
  { id: 'payments', label: 'Payments' },
  { id: 'earnings', label: 'Earnings' },
  { id: 'community', label: 'Community' },
  { id: 'helpline', label: 'Helpline' },
];

const ROLE_NAV_ITEMS = NAV_ITEMS.filter(
  (item) => item.id === 'passenger' || item.id === 'driver' || item.id === 'admin',
);

const SUPPORT_NAV_ITEMS = NAV_ITEMS.filter(
  (item) => item.id === 'language' || item.id === 'payments' || item.id === 'earnings' || item.id === 'community' || item.id === 'helpline',
);

const LOCALIZED_SHELL_COPY: Record<
  string,
  { appName: string; navLabels: Partial<Record<WebNavigationItem, string>> }
> = {
  sw: {
    appName: 'Usafiri wa KONA',
    navLabels: {
      passenger: 'Abiria',
      community: 'Jamii',
      helpline: 'Laini ya msaada',
    },
  },
  lg: {
    appName: 'KONA Transport',
    navLabels: {
      passenger: 'Omugenzi',
      community: 'Ekibiina',
      helpline: 'Omulanga gw’obuyambi',
    },
  },
};

export function WebAppShell(props: WebAppShellProps) {
  return (
    <ThemeProvider preferences={props.preferences}>
      <WebAppShellContent {...props} />
    </ThemeProvider>
  );
}

function WebAppShellContent({
  preferences,
  onPreferencesChange,
  initialSection = 'passenger',
  offline = false,
  onOfflineChange,
  children,
  testID,
}: WebAppShellProps) {
  const { theme } = useTheme();
  const [section, setSection] = useState<WebNavigationItem>(initialSection);
  const localizedCopy = preferences.locale
    ? LOCALIZED_SHELL_COPY[preferences.locale]
    : undefined;
  const motionStyle = webMotionStyle(theme.motionEnabled);
  const viewportWidth =
    typeof Dimensions !== 'undefined' &&
    typeof Dimensions.get === 'function'
      ? Dimensions.get('window')?.width ?? 390
      : 390;
  const compact = viewportWidth < 720;
  const navigateToSection = (nextSection: WebNavigationItem) =>
    setSection(nextSection);
  const modeLabel =
    preferences.theme === 'dark'
      ? 'Dark'
      : preferences.theme === 'system'
        ? 'System'
        : 'Light';

  const togglePreferences = (
    patch: Partial<DisplayPreferences>,
  ): void => {
    onPreferencesChange({ ...preferences, ...patch });
  };

  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        minWidth: 320,
        backgroundColor: theme.canvas,
        ...motionStyle,
      }}
    >
      <View
        testID={`${testID}-header`}
        style={{
          minHeight: 64,
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
          backgroundColor: theme.surface,
          ...motionStyle,
          paddingHorizontal: spacing.x4,
          paddingVertical: spacing.x2,
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.x2,
        }}
      >
        <Text
          testID={`${testID}-brand`}
          style={[typography.heading, { color: theme.brand }]}
        >
          {localizedCopy?.appName ?? 'KONA'}
        </Text>
        <Text
          testID={`${testID}-offline`}
          style={[
            typography.caption,
            { color: offline ? theme.warning : theme.success, fontVariant: ['tabular-nums'] },
          ]}
        >
          {offline ? 'Offline simulation' : 'Online'}
        </Text>
        {onOfflineChange ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle offline simulation"
            onPress={() => onOfflineChange(!offline)}
            testID={`${testID}-offline-toggle`}
            style={{
              minWidth: touchTargets.minimum,
              minHeight: touchTargets.minimum,
              justifyContent: 'center',
              alignItems: 'center',
              borderWidth: 1,
              borderColor: theme.border,
              borderRadius: radii.md,
              paddingHorizontal: spacing.x2,
            }}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              {offline ? 'Go online' : 'Go offline'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={{
          flexDirection: compact ? 'column' : 'row',
          alignItems: 'flex-start',
          minWidth: 0,
          width: '100%',
        }}
      >
        <View
          testID={`${testID}-nav`}
          style={{
            width: compact ? '100%' : 220,
            minWidth: compact ? 0 : 160,
            maxWidth: compact ? undefined : '28%',
            borderRightWidth: compact ? 0 : 1,
            borderRightColor: theme.border,
            borderBottomWidth: compact ? 1 : 0,
            borderBottomColor: compact ? theme.border : 'transparent',
            backgroundColor: theme.surface,
            padding: compact ? spacing.x2 : spacing.x3,
            ...motionStyle,
          }}
        >
          <Text
            style={[typography.caption, { color: theme.textSecondary, marginBottom: spacing.x1 }]}
          >
            Role dashboards
          </Text>
          <View
            testID={`${testID}-role-nav`}
            style={{
              flexDirection: 'row',
              flexWrap: compact ? 'wrap' : 'nowrap',
              width: '100%',
              gap: spacing.x1,
            }}
          >
            {ROLE_NAV_ITEMS.map((item) => (
              <ShellNavButton
                key={item.id}
                item={item}
                active={section === item.id}
                label={localizedCopy?.navLabels[item.id] ?? item.label}
                compact={compact}
                testID={`${testID}-nav-${item.id}`}
                onPress={() => setSection(item.id)}
              />
            ))}
          </View>
          <Text
            style={[typography.caption, { color: theme.textSecondary, marginTop: spacing.x2, marginBottom: spacing.x1 }]}
          >
            Supporting tools
          </Text>
          <View
            testID={`${testID}-support-nav`}
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              width: '100%',
              gap: spacing.x1,
            }}
          >
            {SUPPORT_NAV_ITEMS.map((item) => (
              <ShellNavButton
                key={item.id}
                item={item}
                active={section === item.id}
                label={localizedCopy?.navLabels[item.id] ?? item.label}
                compact
                testID={`${testID}-nav-${item.id}`}
                onPress={() => setSection(item.id)}
              />
            ))}
          </View>
        </View>

        <View
          testID={`${testID}-main`}
          style={{
            flex: 1,
            width: compact ? '100%' : undefined,
            minWidth: compact ? 0 : 240,
            maxWidth: '100%',
            padding: compact ? spacing.x2 : spacing.x4,
            backgroundColor: theme.canvas,
            ...motionStyle,
          }}
        >
          <View
            testID={`${testID}-preferences`}
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: spacing.x2,
              marginBottom: spacing.x4,
              ...motionStyle,
            }}
          >
            <PreferenceButton
              testID={`${testID}-theme-light`}
              label="Light"
              active={modeLabel === 'Light'}
              onPress={() => togglePreferences({ theme: 'light' })}
            />
            <PreferenceButton
              testID={`${testID}-theme-dark`}
              label="Dark"
              active={modeLabel === 'Dark'}
              onPress={() => togglePreferences({ theme: 'dark' })}
            />
            <PreferenceButton
              testID={`${testID}-high-contrast`}
              label="High Contrast"
              active={preferences.highContrast}
              onPress={() => togglePreferences({ highContrast: !preferences.highContrast })}
            />
            <PreferenceButton
              testID={`${testID}-low-data`}
              label="Low Data"
              active={preferences.lowData}
              onPress={() => togglePreferences({ lowData: !preferences.lowData })}
            />
            <PreferenceButton
              testID={`${testID}-reduce-motion`}
              label="Reduce Motion"
              active={preferences.reduceMotion}
              onPress={() => togglePreferences({ reduceMotion: !preferences.reduceMotion })}
            />
          </View>
          <View testID={`${testID}-section`}>
            {children?.(section, navigateToSection)}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

interface PreferenceButtonProps {
  label: string;
  active: boolean;
  onPress: () => void;
  testID: string;
}

interface ShellNavButtonProps {
  item: { id: WebNavigationItem; label: string };
  active: boolean;
  label: string;
  compact: boolean;
  onPress: () => void;
  testID: string;
}

function ShellNavButton({
  item,
  active,
  label,
  compact,
  onPress,
  testID,
}: ShellNavButtonProps) {
  const { theme } = useTheme();
  const roleItem = item.id === 'passenger' || item.id === 'driver' || item.id === 'admin';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      testID={testID}
      style={{
        minHeight: touchTargets.minimum,
        minWidth: compact ? 96 : touchTargets.minimum,
        flexBasis: compact ? (roleItem ? '31%' : '47%') : undefined,
        flexGrow: compact ? 1 : 0,
        justifyContent: 'center',
        borderRadius: radii.md,
        borderWidth: active ? 2 : 1,
        borderColor: active ? theme.primary : theme.border,
        backgroundColor: active ? theme.surfaceRaised : theme.surface,
        marginBottom: compact ? 0 : spacing.x2,
        paddingHorizontal: compact ? spacing.x2 : spacing.x3,
        ...webMotionStyle(theme.motionEnabled),
      }}
    >
      <Text
        numberOfLines={2}
        style={[
          typography.label,
          {
            color: active ? theme.brand : theme.textPrimary,
            textAlign: compact ? 'center' : 'left',
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function PreferenceButton({
  label,
  active,
  onPress,
  testID,
}: PreferenceButtonProps) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      testID={testID}
      style={{
        minWidth: touchTargets.minimum,
        minHeight: touchTargets.minimum,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: active ? 2 : 1,
        borderColor: active ? theme.primary : theme.border,
        borderRadius: radii.md,
        backgroundColor: active ? theme.primary : theme.surface,
        paddingHorizontal: spacing.x3,
        ...webMotionStyle(theme.motionEnabled),
      }}
    >
      <Text
        style={[
          typography.label,
          { color: active ? theme.textInverse : theme.textPrimary },
        ]}
      >
        {active ? `✓ ${label}` : label}
      </Text>
    </Pressable>
  );
}
