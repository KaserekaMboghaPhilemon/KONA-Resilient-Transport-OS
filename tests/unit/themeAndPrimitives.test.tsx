import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');
  const View = ({ children, ...props }: any) => React.createElement('View', props, children);
  const Text = ({ children, ...props }: any) => React.createElement('Text', props, children);
  const ActivityIndicator = (props: any) => React.createElement('ActivityIndicator', props);
  const Pressable = ({ children, style, onPress, testID, accessibilityLabel, ...props }: any) => {
    const resolved = typeof style === 'function' ? style({ pressed: false }) : style;
    return React.createElement(
      'Pressable',
      { ...props, onPress, testID, accessibilityLabel, style: resolved },
      typeof children === 'function' ? children({ pressed: false }) : children,
    );
  };
  return {
    View,
    Text,
    Pressable,
    ActivityIndicator,
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
    },
    StyleSheet: {
      create: (styles: any) => styles,
      flatten: (style: any) =>
        (Array.isArray(style)
          ? style.flat(Infinity).reduce(
              (acc: any, entry: any) =>
                entry && typeof entry === 'object'
                  ? { ...acc, ...entry }
                  : acc,
              {},
            )
          : style ?? {}),
    },
    Platform: { OS: 'web', select: (values: any) => values.web ?? values.default },
    PixelRatio: { getFontScale: () => 1, get: () => 1 },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
  };
});

import { render, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { resolveLightTheme } from '../../src/theme/light';
import { resolveDarkTheme } from '../../src/theme/dark';
import { resolveHighContrastTheme } from '../../src/theme/highContrast';
import { KButton, KStateView } from '../../src/components/ui/primitives';
import {
  AmountRow,
  FinancialSummary,
  MoneyText,
  StatusPill,
} from '../../src/components/financial/primitives';
import { touchTargets } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

const preferences = {
  theme: 'light' as const,
  highContrast: false,
  lowData: false,
  reduceMotion: false,
};

describe('KONA theme and primitives', () => {
  it('resolves Light, Dark, and High-Contrast / Low-Data tokens', () => {
    const light = resolveLightTheme(preferences);
    expect(light.canvas).toBe('#F8FAFC');
    expect(light.surface).toBe('#FFFFFF');
    expect(light.textPrimary).toBe('#0F172A');
    expect(light.primary).toBe('#BE123C');

    const dark = resolveDarkTheme({ ...preferences, theme: 'dark' });
    expect(dark.canvas).toBe('#0B0F19');
    expect(dark.canvas).not.toBe('#000000');
    expect(dark.surfaceRaised).toBe('#1E293B');
    expect(dark.primary).toBe('#BE123C');
    expect(dark.emergency).toBe('#EF4444');

    const lowData = resolveHighContrastTheme(
      resolveDarkTheme({ ...preferences, theme: 'dark', highContrast: true, lowData: true }),
      { ...preferences, theme: 'dark', highContrast: true, lowData: true, reduceMotion: true },
    );
    expect(lowData.shadow).toBe('none');
    expect(lowData.motionEnabled).toBe(false);
  });

  it('uses tabular-nums and 48dp / 52-56dp targets', async () => {
    expect(typography.mono.fontVariant).toContain('tabular-nums');
    expect(touchTargets.minimum).toBe(48);
    expect(touchTargets.primaryMin).toBe(52);
    expect(touchTargets.primaryMax).toBe(56);

    const view = await render(
      <ThemeProvider preferences={{ theme: 'light' }}>
        <KButton label="Continue" onPress={() => undefined} testID="primary-button" />
        <MoneyText value="1,250" currency="KES" testID="money" />
      </ThemeProvider>,
    );
    const button = view.getByTestId('primary-button');
    expect(button.props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ minHeight: 52, maxHeight: 56 }),
      ]),
    );
    const money = view.getByTestId('money');
    expect(money.props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fontVariant: ['tabular-nums'] }),
      ]),
    );
  });

  it('renders paired icon and text status labels', async () => {
    const view = await render(
      <ThemeProvider preferences={{ theme: 'light' }}>
        <StatusPill status="succeeded" testID="status" />
      </ThemeProvider>,
    );
    expect(view.getByTestId('status').props.accessibilityLabel).toBe('✓ Succeeded');
  });

  it('renders all five baseline UI states', async () => {
    const states = ['loading', 'empty', 'offline', 'error', 'success'] as const;
    for (const state of states) {
      const view = await render(
        <ThemeProvider preferences={{ theme: 'light' }}>
          <KStateView
            state={state}
            testID={`state-${state}`}
            description="State description"
            onRetry={() => undefined}
          />
        </ThemeProvider>,
      );
      expect(view.getByTestId(`state-${state}`)).toBeTruthy();
    }
  });

  it('renders amount and financial summary primitives', async () => {
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', highContrast: true, lowData: true }}>
        <AmountRow label="Driver earning" value="850" currency="KES" testID="amount-row" />
        <FinancialSummary
          title="Trip summary"
          status="pending"
          rows={[{ label: 'Fare', value: '1,000', currency: 'KES' }]}
          testID="summary"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('amount-row')).toBeTruthy();
    expect(view.getByTestId('summary')).toBeTruthy();
  });

  it('fires primary button actions', async () => {
    const onPress = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'light' }}>
        <KButton label="Continue" onPress={onPress} testID="action-button" />
      </ThemeProvider>,
    );
    fireEvent.press(view.getByTestId('action-button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
