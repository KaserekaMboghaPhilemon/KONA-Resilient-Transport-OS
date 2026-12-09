import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type { LocaleMetadata } from '../../client/types';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { KSkeleton, KEmptyState } from '../../components/ui/primitives';
import { localeRegionLabel, searchLocales } from './localeService';
import { webMotionStyle } from '../../theme/motion';

export interface LanguageSwitcherModalProps {
  visible: boolean;
  locales: LocaleMetadata[];
  activeLocaleCode: string;
  loading?: boolean;
  cached?: boolean;
  error?: string | null;
  onClose: () => void;
  onSelect: (locale: LocaleMetadata) => void;
  testID?: string;
}

export function LanguageSwitcherModal({
  visible,
  locales,
  activeLocaleCode,
  loading = false,
  cached = false,
  error,
  onClose,
  onSelect,
  testID,
}: LanguageSwitcherModalProps) {
  const { theme } = useTheme();
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => searchLocales(locales, query), [locales, query]);
  const activeLocale = locales.find(
    (locale) => locale.code.toLowerCase() === activeLocaleCode.trim().toLowerCase(),
  );

  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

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
            maxHeight: '82%',
            backgroundColor: theme.surface,
            borderTopLeftRadius: radii.xl,
            borderTopRightRadius: radii.xl,
            borderWidth: 1,
            borderColor: theme.border,
            padding: spacing.x4,
            ...webMotionStyle(theme.motionEnabled),
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View style={{ flex: 1, paddingRight: spacing.x2 }}>
              <Text style={[typography.heading, { color: theme.textPrimary }]}>
                Choose language
              </Text>
              {activeLocale ? (
                <View
                  testID={`${testID}-active-locale`}
                  style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.x1, flexWrap: 'wrap' }}
                >
                  {activeLocale.countries.slice(0, 2).map((country) => (
                    <View
                      key={country.iso2}
                      testID={`${testID}-active-flag-${country.iso2}`}
                      style={{ alignItems: 'center', marginRight: spacing.x1 }}
                    >
                      <Text style={{ fontSize: 16, lineHeight: 20 }}>{country.flag}</Text>
                      <Text style={[typography.caption, { color: theme.textSecondary, fontSize: 8 }]}>{country.iso2}</Text>
                    </View>
                  ))}
                  <Text
                    numberOfLines={2}
                    style={[typography.caption, { color: theme.textSecondary, flexShrink: 1 }]}
                  >
                    {`${activeLocale.endonym} (${activeLocale.englishName}) · ${localeRegionLabel(activeLocale)}`}
                  </Text>
                </View>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close language switcher"
              onPress={onClose}
              testID={`${testID}-close`}
              style={{
                minWidth: touchTargets.minimum,
                minHeight: touchTargets.minimum,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={[typography.title, { color: theme.textPrimary }]}>×</Text>
            </Pressable>
          </View>

          {cached ? (
            <Text
              testID={`${testID}-cached`}
              accessibilityLabel="Offline cached languages"
              style={[
                typography.caption,
                { color: theme.warning, marginTop: spacing.x2 },
              ]}
            >
              Offline / cached
            </Text>
          ) : null}
          {error ? (
            <Text
              testID={`${testID}-error`}
              style={[
                typography.caption,
                { color: theme.danger, marginTop: spacing.x1 },
              ]}
            >
              {error}
            </Text>
          ) : null}

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search language, code, or country"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="Search languages"
            testID={`${testID}-search`}
            style={{
              minHeight: touchTargets.minimum,
              marginTop: spacing.x3,
              borderWidth: 1,
              borderColor: theme.borderStrong,
              borderRadius: radii.md,
              color: theme.textPrimary,
              backgroundColor: theme.surfaceRaised,
              paddingHorizontal: spacing.x3,
            }}
          />

          {loading ? (
            <View testID={`${testID}-loading`} style={{ marginTop: spacing.x4 }}>
              <KSkeleton height={72} />
              <View style={{ height: spacing.x2 }} />
              <KSkeleton height={72} />
            </View>
          ) : filtered.length === 0 ? (
            <View testID={`${testID}-empty`}>
              <KEmptyState
                title="No languages found"
                description="Try an endonym, language name, or country."
              />
            </View>
          ) : (
            <View testID={`${testID}-list`} style={{ marginTop: spacing.x3 }}>
              {filtered.map((locale) => (
                <Pressable
                  key={locale.code}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${locale.endonym}`}
                  accessibilityState={{
                    selected: locale.code === activeLocaleCode,
                  }}
                  onPress={() => onSelect(locale)}
                  testID={`${testID}-${locale.code}`}
                  style={({ pressed }) => ({
                    minHeight: touchTargets.minimum,
                    borderBottomWidth: 1,
                    borderBottomColor: theme.border,
                    paddingVertical: spacing.x2,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    opacity: pressed ? 0.72 : 1,
                  })}
                >
                  <View style={{ flex: 1, paddingRight: spacing.x2 }}>
                    <Text
                      style={[
                        typography.title,
                        {
                          color: theme.textPrimary,
                          textAlign: locale.rtl ? 'right' : 'left',
                        },
                      ]}
                    >
                      {locale.endonym}
                    </Text>
                    <Text
                      style={[
                        typography.caption,
                        { color: theme.textSecondary, marginTop: spacing.x1 },
                      ]}
                      numberOfLines={1}
                    >
                      {`${locale.englishName} · ${localeRegionLabel(locale)}`}
                    </Text>
                  </View>
                  <View
                    testID={`${testID}-${locale.code}-flags`}
                    style={{ flexDirection: 'row', alignItems: 'center' }}
                  >
                    {locale.flags.slice(0, 2).map((flag, index) => (
                      <View
                        key={`${locale.code}-${flag}-${index}`}
                        testID={`${testID}-${locale.code}-flag-${locale.countries[index]?.iso2 ?? 'REGION'}`}
                        style={{ alignItems: 'center', marginLeft: index === 0 ? 0 : spacing.x1 }}
                      >
                        <Text style={{ fontSize: 18, lineHeight: 22 }}>{flag}</Text>
                        {locale.countries[index] ? (
                          <Text style={[typography.caption, { color: theme.textSecondary, fontSize: 8, lineHeight: 10 }]}>
                            {locale.countries[index].iso2}
                          </Text>
                        ) : null}
                      </View>
                    ))}
                    {locale.flags.length > 2 ? (
                      <Text
                        style={[
                          typography.caption,
                          { color: theme.textSecondary, marginLeft: spacing.x1 },
                        ]}
                      >
                        +{locale.flags.length - 2}
                      </Text>
                    ) : null}
                    {locale.rtl ? (
                      <View
                        testID={`${testID}-${locale.code}-rtl`}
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
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
