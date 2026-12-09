import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type { LocaleMetadata } from '../../client/types';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { localeRegionLabel } from './localeService';
import { webMotionStyle } from '../../theme/motion';

export interface LanguageChipProps {
  locale: LocaleMetadata;
  onPress: () => void;
  testID?: string;
}

export function LanguageChip({
  locale,
  onPress,
  testID,
}: LanguageChipProps) {
  const { theme } = useTheme();
  const primary = locale.flags.slice(0, 3);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Language ${locale.endonym} (${locale.englishName}), ${localeRegionLabel(locale)}`}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: touchTargets.minimum,
        minWidth: touchTargets.minimum,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: radii.pill,
        backgroundColor: theme.surface,
        paddingHorizontal: spacing.x3,
        paddingVertical: spacing.x2,
        opacity: pressed ? 0.75 : 1,
        ...webMotionStyle(theme.motionEnabled),
      })}
    >
      <View
        testID={`${testID}-flags`}
        style={{ flexDirection: 'row', alignItems: 'center', marginRight: spacing.x2 }}
      >
        {primary.map((flag, index) => (
          <View key={`${flag}-${index}`} style={{ alignItems: 'center', marginLeft: index === 0 ? 0 : spacing.x1 }}>
            <Text style={{ fontSize: 16, lineHeight: 20 }}>{flag}</Text>
            {locale.countries[index] ? (
              <Text
                testID={`${testID}-flag-${locale.countries[index].iso2}`}
                style={[typography.caption, { color: theme.textSecondary, fontSize: 8, lineHeight: 10 }]}
              >
                {locale.countries[index].iso2}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={[typography.label, { color: theme.textPrimary }]}
        >
          {locale.endonym}
        </Text>
        <Text
          numberOfLines={1}
          style={[typography.caption, { color: theme.textSecondary }]}
        >
          {`${locale.englishName} · ${localeRegionLabel(locale)}`}
        </Text>
      </View>
      {locale.rtl ? (
        <View
          testID={`${testID}-rtl`}
          accessibilityLabel="RTL"
          style={{
            marginLeft: spacing.x2,
            borderWidth: 1,
            borderColor: theme.borderStrong,
            borderRadius: radii.sm,
            paddingHorizontal: spacing.x1,
          }}
        >
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            RTL
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
