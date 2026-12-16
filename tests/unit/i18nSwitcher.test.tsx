import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');
  type PressState = { pressed: boolean };
  type Content = React.ReactNode | ((state: PressState) => React.ReactNode);
  type Style = unknown | ((state: PressState) => unknown);
  type NativeProps = {
    children?: Content;
    style?: Style;
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
    value?: string;
    onChangeText?: (value: string) => void;
    visible?: boolean;
    [key: string]: unknown;
  };
  const resolveContent = (children: Content | undefined) =>
    typeof children === 'function' ? children({ pressed: false }) : children;
  const View = ({ children, ...props }: NativeProps) =>
    React.createElement('View', props, resolveContent(children));
  const Text = ({ children, ...props }: NativeProps) =>
    React.createElement('Text', props, resolveContent(children));
  const Pressable = ({ children, style, ...props }: NativeProps) =>
    React.createElement(
      'Pressable',
      {
        ...props,
        style: typeof style === 'function' ? style({ pressed: false }) : style,
      },
      resolveContent(children),
    );
  const TextInput = (props: NativeProps) =>
    React.createElement('TextInput', props);
  const Modal = ({ children, visible, ...props }: NativeProps) =>
    visible
      ? React.createElement('Modal', props, resolveContent(children))
      : null;
  const flatten = (style: unknown) => {
    const styles = Array.isArray(style) ? style.flat(Infinity) : [style];
    return styles.reduce<Record<string, unknown>>(
      (acc, entry) =>
        entry && typeof entry === 'object' && !Array.isArray(entry)
          ? { ...acc, ...entry }
          : acc,
      {},
    );
  };
  return {
    View,
    Text,
    Pressable,
    TextInput,
    Modal,
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
    },
    StyleSheet: {
      create: (styles: unknown) => styles,
      flatten,
    },
  };
});

import { act, cleanup, render } from '@testing-library/react-native';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { ApiClient } from '../../src/client/apiClient';
import { MemoryOfflineStorageAdapter } from '../../src/storage/memory/memoryAdapter';
import {
  LocaleService,
  normalizeLocaleMetadata,
} from '../../src/features/i18n/localeService';
import { LanguageChip } from '../../src/features/i18n/LanguageChip';
import { LanguageSwitcherModal } from '../../src/features/i18n/LanguageSwitcherModal';
import type { LocaleMetadata, LanguageMetadata } from '../../src/client/types';
import { touchTargets } from '../../src/theme/spacing';
import { getPassengerAudioCopy } from '../../src/features/i18n/passengerAudioCopy';

afterEach(() => {
  cleanup();
});

const swahili = normalizeLocaleMetadata({
  code: 'sw',
  english_name: 'Swahili',
  native_name: 'Kiswahili',
  aliases: ['Kiswahili'],
  category: 'national_official',
  countries: [
    { iso2: 'KE', name: 'Kenya', flag: '🇰🇪' },
    { iso2: 'TZ', name: 'Tanzania', flag: '🇹🇿' },
    { iso2: 'UG', name: 'Uganda', flag: '🇺🇬' },
  ],
  has_custom_ui_bundle: true,
});

const arabic = normalizeLocaleMetadata({
  code: 'ar',
  english_name: 'Arabic',
  native_name: 'العربية',
  aliases: ['Arabic'],
  category: 'national_official',
  countries: [
    { iso2: 'SD', name: 'Sudan', flag: '🇸🇩' },
    { iso2: 'SS', name: 'South Sudan', flag: '🇸🇸' },
  ],
  has_custom_ui_bundle: false,
});

const dinka: LocaleMetadata = {
  code: 'din',
  endonym: 'Thuɔŋjäŋ',
  englishName: 'Dinka',
  aliases: ['Jieng', 'Thuongjang'],
  category: 'regional_indigenous',
  countries: [{ iso2: 'SS', name: 'South Sudan', flag: '🇸🇸' }],
  flags: ['🇸🇸'],
  rtl: false,
  hasCustomUiBundle: false,
};

const nuer: LocaleMetadata = {
  code: 'nus',
  endonym: 'Thok Naath',
  englishName: 'Nuer',
  aliases: ['Naath'],
  category: 'regional_indigenous',
  countries: [
    { iso2: 'SS', name: 'South Sudan', flag: '🇸🇸' },
    { iso2: 'ET', name: 'Ethiopia', flag: '🇪🇹' },
  ],
  flags: ['🇸🇸', '🇪🇹'],
  rtl: false,
  hasCustomUiBundle: false,
};

function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe('FE-2 i18n switcher', () => {
  it('provides localized Audio Assist labels with a safe English fallback', () => {
    expect(getPassengerAudioCopy('en').readSummary).toBe('Read Trip Summary');
    expect(getPassengerAudioCopy('sw-KE').readSummary).toBe(
      'Soma Muhtasari wa Safari',
    );
    expect(getPassengerAudioCopy('lg').speakPickupDestination).toBe(
      'Yogera We Bakutwala / Ew’Ogenda',
    );
    expect(getPassengerAudioCopy('din').title).toBe('Audio / Voice Assist');
  });

  it('renders Swahili endonym, multiple country flags, and Arabic RTL indicator', async () => {
    const view = await render(
      <ThemeProvider preferences={{ theme: 'light' }}>
        <LanguageChip locale={swahili} onPress={() => undefined} testID="sw-chip" />
        <LanguageChip locale={arabic} onPress={() => undefined} testID="ar-chip" />
        <LanguageChip locale={dinka} onPress={() => undefined} testID="din-chip" />
      </ThemeProvider>,
    );
    expect(view.getByText('Kiswahili')).toBeTruthy();
    expect(view.getByText('Swahili · Kenya, Tanzania, Uganda')).toBeTruthy();
    expect(view.getByText('Dinka · South Sudan')).toBeTruthy();
    expect(view.getByTestId('sw-chip-flags')).toBeTruthy();
    expect(view.getByTestId('sw-chip-flag-KE')).toBeTruthy();
    expect(view.getByTestId('sw-chip-flag-TZ')).toBeTruthy();
    expect(view.getByText('KE')).toBeTruthy();
    expect(view.getByText('TZ')).toBeTruthy();
    expect(view.getByTestId('ar-chip-rtl')).toBeTruthy();
  });

  it('searches by endonym, English name, country, and shows empty/offline states', async () => {
    const view = await render(
      <ThemeProvider
        preferences={{
          theme: 'dark',
          highContrast: true,
          lowData: true,
          reduceMotion: true,
        }}
      >
        <LanguageSwitcherModal
          visible
          locales={[swahili, arabic, dinka, nuer]}
          activeLocaleCode="sw"
          cached
          error="Network unavailable."
          onClose={() => undefined}
          onSelect={() => undefined}
          testID="switcher"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('switcher-cached')).toBeTruthy();
    expect(view.getByTestId('switcher-active-locale')).toBeTruthy();
    const search = view.getByTestId('switcher-search');
    await act(async () => {
      search.props.onChangeText('Dinka');
    });
    expect(view.getByTestId('switcher-din')).toBeTruthy();
    expect(view.queryByTestId('switcher-empty')).toBeNull();
    await act(async () => {
      search.props.onChangeText('DIN');
    });
    expect(view.getByTestId('switcher-din')).toBeTruthy();
    expect(view.queryByTestId('switcher-empty')).toBeNull();
    await act(async () => {
      search.props.onChangeText('ET');
    });
    expect(view.getByTestId('switcher-nus')).toBeTruthy();
    expect(view.queryByTestId('switcher-empty')).toBeNull();
    await act(async () => {
      search.props.onChangeText('South Sudan');
    });
    expect(view.getByTestId('switcher-din')).toBeTruthy();
    await act(async () => {
      search.props.onChangeText('zz-no-language');
    });
    expect(await view.findByTestId('switcher-empty')).toBeTruthy();
  });

  it('falls back to cached bundle and English-safe interpolation', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    await storage.putEntity(
      'language_catalog',
      'catalog',
      [swahili, arabic, dinka, nuer],
    );
    await storage.putEntity('language_bundle', 'en', {
      status: 'ok',
      locale: 'en',
      version: '1.0.0',
      strings: {
        greeting: 'Hello {{name}}',
        missing_default: 'Fallback',
      },
    });
    await storage.putEntity('language_bundle', 'sw', {
      status: 'ok',
      locale: 'sw',
      version: '1.0.0',
      strings: {
        greeting: 'Jambo {{name}}',
      },
    });
    const apiClient = new ApiClient({
      baseUrl: 'https://api.test',
      transport: async () => {
        throw { name: 'NetworkError' };
      },
    });
    const service = new LocaleService({ apiClient, storage });
    const result = await service.loadCatalog();
    expect(result.source).toBe('cache');
    expect(result.locales.map((locale) => locale.code)).toContain('sw');
    expect(result.bundles.sw).toBeTruthy();
    expect(
      service.interpolate(result.bundles.sw, 'greeting', { name: 'Amina' }),
    ).toBe('Jambo Amina');
    expect(
      service.interpolate(result.bundles.sw, 'missing_default'),
    ).toBe('Fallback');
  });

  it('loads network catalog and bundle and supports interpolation fallback keys', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    const catalog: LanguageMetadata[] = [
      {
        code: 'sw',
        english_name: 'Swahili',
        native_name: 'Kiswahili',
        aliases: ['Kiswahili'],
        category: 'national_official',
        countries: [
          { iso2: 'KE', name: 'Kenya', flag: '🇰🇪' },
          { iso2: 'TZ', name: 'Tanzania', flag: '🇹🇿' },
        ],
        has_custom_ui_bundle: true,
      },
    ];
    const apiClient = new ApiClient({
      baseUrl: 'https://api.test',
      transport: async (url) => {
        if (url.includes('/languages')) {
          return response({ status: 'ok', total: 1, languages: catalog });
        }
        return response({
          status: 'ok',
          locale: 'sw',
          version: '1.0.0',
          strings: { greeting: 'Jambo {{name}}' },
        });
      },
    });
    const service = new LocaleService({ apiClient, storage });
    const loaded = await service.loadCatalog();
    expect(loaded.source).toBe('network');
    expect(loaded.locales[0].endonym).toBe('Kiswahili');
    expect(
      service.interpolate(loaded.bundles.sw, 'greeting', { name: 'Amina' }),
    ).toBe('Jambo Amina');
  });

  it.each([
    ['Light', { theme: 'light' as const, highContrast: false, lowData: false, reduceMotion: false }],
    ['Dark', { theme: 'dark' as const, highContrast: false, lowData: false, reduceMotion: false }],
    ['High-Contrast / Low-Data', { theme: 'dark' as const, highContrast: true, lowData: true, reduceMotion: true }],
  ])('uses 48dp targets with %s preferences', async (_mode, preferences) => {
    expect(touchTargets.minimum).toBe(48);
    const view = await render(
      <ThemeProvider preferences={preferences}>
        <LanguageChip locale={dinka} onPress={() => undefined} testID="chip" />
      </ThemeProvider>,
    );
    const chip = view.getByTestId('chip');
    expect(chip.props.style.minHeight).toBe(48);
    expect(chip.props.style.minWidth).toBe(48);
  });
});
