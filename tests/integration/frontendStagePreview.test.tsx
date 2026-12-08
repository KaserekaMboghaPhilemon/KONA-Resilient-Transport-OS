import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');

  type Props = {
    children?: React.ReactNode;
    style?: unknown;
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
  };

  const View = ({ children, ...props }: Props) =>
    React.createElement('View', props, children);
  const Text = ({ children, ...props }: Props) =>
    React.createElement('Text', props, children);
  const TextInput = (props: Props & {
    value?: string;
    onChangeText?: (value: string) => void;
  }) => React.createElement('TextInput', props);
  const Pressable = ({
    children,
    style,
    onPress,
    testID,
    accessibilityLabel,
    ...props
  }: Props & { style?: unknown }) =>
    React.createElement(
      'Pressable',
      {
        ...props,
        onPress,
        testID,
        accessibilityLabel,
        style: typeof style === 'function'
          ? (style as (state: { pressed: boolean }) => unknown)({ pressed: false })
          : style,
      },
      typeof children === 'function'
        ? (children as (state: { pressed: boolean }) => React.ReactNode)({
            pressed: false,
          })
        : children,
    );
  const ScrollView = ({ children, ...props }: Props) =>
    React.createElement('ScrollView', props, children);
  const Modal = ({
    children,
    visible,
  }: Props & { visible?: boolean }) =>
    visible ? React.createElement('Modal', {}, children) : null;

  return {
    View,
    Text,
    TextInput,
    Pressable,
    ScrollView,
    Modal,
    ActivityIndicator: () => React.createElement('ActivityIndicator'),
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
    },
    Platform: { OS: 'web' },
    Dimensions: {
      get: () => ({ width: 390, height: 844 }),
    },
    StyleSheet: {
      create: (styles: unknown) => styles,
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? style.flat(Infinity).reduce<Record<string, unknown>>(
              (acc, entry) =>
                entry && typeof entry === 'object'
                  ? { ...acc, ...(entry as Record<string, unknown>) }
                  : acc,
              {},
            )
          : style,
    },
  };
});

import { cleanup, render, userEvent } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { FrontendStagePreview } from '../../src/preview/FrontendStagePreview';

afterEach(() => {
  cleanup();
});

describe('Frontend stage preview integration', () => {
  it('navigates all completed frontend slices and toggles offline/display modes', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(
      <FrontendStagePreview
        initialSection="passenger"
        initialOffline={false}
      />,
    );

    expect(view.getByTestId('stage-passenger')).toBeTruthy();

    const navigation: Array<[string, string]> = [
      ['driver', 'stage-driver'],
      ['language', 'stage-language'],
      ['payments', 'stage-payments'],
      ['earnings', 'stage-earnings'],
      ['community', 'stage-community'],
      ['helpline', 'stage-helpline'],
    ];
    for (const [section, stageTestId] of navigation) {
      await user.press(view.getByTestId(`frontend-shell-nav-${section}`));
      expect(view.getByTestId(stageTestId)).toBeTruthy();
    }

    await user.press(view.getByTestId('frontend-shell-nav-language'));
    await user.press(view.getByTestId('stage-language-chip'));
    const languageSearch = view.getByTestId('stage-language-modal-search');
    await user.type(languageSearch, 'dinka');
    expect(view.getByTestId('stage-language-modal-din')).toBeTruthy();
    expect(view.queryByTestId('stage-language-modal-empty')).toBeNull();

    await user.clear(languageSearch);
    await user.type(languageSearch, 'Uganda');
    expect(view.getByTestId('stage-language-modal-lg')).toBeTruthy();
    expect(view.getByTestId('stage-language-modal-sw')).toBeTruthy();

    await user.clear(languageSearch);
    await user.type(languageSearch, 'Luganda');
    await user.press(view.getByTestId('stage-language-modal-lg'));
    expect(view.getByText('Luganda · Uganda')).toBeTruthy();
    expect(view.getByText('Omugenzi')).toBeTruthy();
    expect(view.getByText('KONA Transport')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-theme-dark'));
    expect(view.getByTestId('frontend-shell').props.style.backgroundColor).toBe(
      '#151C20',
    );
    expect(
      view.getByTestId('frontend-shell-header').props.style.backgroundColor,
    ).toBe('#202A30');
    expect(view.getByTestId('frontend-shell-nav').props.style.backgroundColor).toBe(
      '#202A30',
    );

    await user.press(view.getByTestId('frontend-shell-high-contrast'));
    expect(view.getByTestId('frontend-shell').props.style.backgroundColor).toBe(
      '#000000',
    );
    expect(
      view.getByTestId('frontend-shell-header').props.style.backgroundColor,
    ).toBe('#050505');
    expect(
      view.getByTestId('frontend-shell-nav').props.style.borderRightColor,
    ).toBe(
      '#B3C3BE',
    );

    await user.press(view.getByTestId('frontend-shell-nav-driver'));
    const heroStyle = StyleSheet.flatten(
      view.getByTestId('stage-driver-hero').props.style,
    );
    const headingStyle = StyleSheet.flatten(
      view.getByTestId('stage-driver-hero-title').props.style,
    );
    expect(heroStyle.backgroundColor).toBe('#050505');
    expect(heroStyle.borderColor).toBe('#B3C3BE');
    expect(headingStyle.color).toBe('#FFFFFF');
    expect(view.getByTestId('stage-driver').props.style.paddingTop).toBe(24);

    await user.press(view.getByTestId('frontend-shell-low-data'));
    await user.press(view.getByTestId('frontend-shell-reduce-motion'));
    await user.press(view.getByTestId('frontend-shell-offline-toggle'));

    expect(view.getByTestId('frontend-shell-offline')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-nav-driver'));
    expect(view.getByTestId('stage-driver-hero-title').props.children).toBe('Shift online');
    expect(view.getByTestId('stage-driver').props.style.paddingTop).toBe(24);

    await user.press(view.getByTestId('frontend-shell-nav-passenger'));
    expect(view.getByTestId('stage-passenger')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-theme-light'));
  });

  it('visibly selects reduce motion and removes web transitions', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview />);
    const reduceMotion = view.getByTestId('frontend-shell-reduce-motion');

    expect(reduceMotion.props.accessibilityState.selected).toBe(false);
    await user.press(reduceMotion);
    expect(
      view.getByTestId('frontend-shell-reduce-motion').props.accessibilityState
        .selected,
    ).toBe(true);
    expect(view.getByText('✓ Reduce Motion')).toBeTruthy();
    expect(view.getByTestId('frontend-shell').props.style.transitionDuration).toBe(
      '0ms',
    );
    expect(
      view.getByTestId('frontend-shell').props.style.transitionProperty,
    ).toBe('none');

    await user.press(view.getByTestId('frontend-shell-reduce-motion'));
    expect(
      view.getByTestId('frontend-shell').props.style.transitionDuration,
    ).toBe('180ms');
  });

  it('provides ride tiers, passenger SOS access, and an admin operations dashboard', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(
      <FrontendStagePreview initialOffline initialSection="passenger" />,
    );

    expect(view.getByTestId('stage-passenger-tier-standard').props.accessibilityState.selected).toBe(
      true,
    );
    await user.press(view.getByTestId('stage-passenger-tier-family'));
    expect(view.getByTestId('stage-passenger-tier-selected').props.children).toBe(
      'Selected: Family',
    );
    await user.press(view.getByTestId('stage-passenger-sos'));
    expect(view.getByTestId('stage-helpline')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-nav-driver'));
    expect(view.getByTestId('stage-driver-hero-title').props.children).toBe('Shift online');
    await user.press(view.getByTestId('stage-driver-shift-toggle'));
    expect(view.getByTestId('stage-driver-hero-title').props.children).toBe('Shift offline');

    await user.press(view.getByTestId('frontend-shell-nav-admin'));
    expect(view.getByTestId('stage-admin-overview')).toBeTruthy();
    expect(view.getByTestId('stage-admin-dispatch')).toBeTruthy();
    expect(view.getByTestId('stage-admin-reconciliation')).toBeTruthy();
    expect(view.getByTestId('stage-admin-telemetry')).toBeTruthy();
    expect(view.getByTestId('stage-admin-emergency')).toBeTruthy();
    expect(view.getByTestId('stage-admin-connectivity')).toBeTruthy();
    expect(view.getByTestId('stage-admin-outbox')).toBeTruthy();
  });
});
