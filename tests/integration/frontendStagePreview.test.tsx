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

import { act, cleanup, fireEvent, render } from '@testing-library/react-native';
import { FrontendStagePreview } from '../../src/preview/FrontendStagePreview';

afterEach(() => {
  cleanup();
});

describe('Frontend stage preview integration', () => {
  it('navigates all completed frontend slices and toggles offline/display modes', async () => {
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
      await act(async () => {
        fireEvent.press(view.getByTestId(`frontend-shell-nav-${section}`));
      });
      expect(view.getByTestId(stageTestId)).toBeTruthy();
    }

    await act(async () => {
      fireEvent.press(view.getByTestId('frontend-shell-theme-dark'));
      fireEvent.press(view.getByTestId('frontend-shell-high-contrast'));
      fireEvent.press(view.getByTestId('frontend-shell-low-data'));
      fireEvent.press(view.getByTestId('frontend-shell-reduce-motion'));
      fireEvent.press(view.getByTestId('frontend-shell-offline-toggle'));
    });

    expect(view.getByTestId('frontend-shell-offline')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByTestId('frontend-shell-nav-passenger'));
    });
    expect(view.getByTestId('stage-passenger')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByTestId('frontend-shell-theme-light'));
    });
  });
});
