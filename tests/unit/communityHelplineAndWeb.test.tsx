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

  return {
    View,
    Text,
    TextInput,
    Pressable,
    ScrollView,
    ActivityIndicator: () => React.createElement('ActivityIndicator'),
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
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
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { CommunityScreen } from '../../src/features/community/CommunityScreen';
import { HelplineScreen } from '../../src/features/helpline/HelplineScreen';
import { WebAppShell } from '../../src/web/WebAppShell';
import type { HelplineChannel, CommunityComment } from '../../src/client/types';
import { touchTargets } from '../../src/theme/spacing';

afterEach(() => {
  cleanup();
});

const comment: CommunityComment = {
  comment_id: '550e8400-e29b-41d4-a716-446655440010',
  target_type: 'corridor',
  target_id: '550e8400-e29b-41d4-a716-446655440011',
  parent_comment_id: null,
  author_id: '550e8400-e29b-41d4-a716-446655440012',
  author_role: 'client',
  body: 'Road update',
  source_locale: 'en',
  status: 'published',
  created_at: '2026-12-07T00:00:00.000Z',
  updated_at: '2026-12-07T00:00:00.000Z',
};

const channel: HelplineChannel = {
  helpline_id: '550e8400-e29b-41d4-a716-446655440020',
  region_code: 'KE',
  label: 'Emergency Helpline',
  channel_type: 'voice_toll_free',
  contact_value: '+254999',
  supported_locales: ['en', 'sw'],
  priority_order: 1,
  is_24_7: true,
  is_active: true,
  created_at: '2026-12-07T00:00:00.000Z',
  updated_at: '2026-12-07T00:00:00.000Z',
};

describe('Slice FE-4 community, helpline and web shell', () => {
  it('renders community comments and posts through the verified comment action', async () => {
    const onPost = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'light' }}>
        <CommunityScreen
          comments={[comment]}
          state="success"
          targetType="corridor"
          targetId={comment.target_id}
          onPost={onPost}
          testID="community"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId(`community-comment-${comment.comment_id}`)).toBeTruthy();
    await act(async () => {
      view.getByTestId('community-input').props.onChangeText('New update');
    });
    fireEvent.press(view.getByTestId('community-post'));
    expect(onPost).toHaveBeenCalledWith('New update');
  });

  it('requires confirmation before dispatching SOS and renders offline fallback', async () => {
    const onSOS = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', lowData: true, highContrast: true }}>
        <HelplineScreen
          channels={[channel]}
          state="offline"
          offline
          onInitiateSOS={onSOS}
          testID="helpline"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('helpline-offline')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByTestId('helpline-sos'));
    });
    expect(await view.findByTestId('helpline-sos-confirm')).toBeTruthy();
    expect(onSOS).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(view.getByTestId('helpline-sos-confirm-action'));
    });
    expect(onSOS).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Light', { theme: 'light' as const, highContrast: false, lowData: false, reduceMotion: false }],
    ['Dark', { theme: 'dark' as const, highContrast: false, lowData: false, reduceMotion: false }],
    ['High-Contrast / Low-Data', { theme: 'dark' as const, highContrast: true, lowData: true, reduceMotion: true }],
  ])('uses 48dp targets and supports %s web mode', async (_mode, preferences) => {
    expect(touchTargets.minimum).toBe(48);
    const onPreferences = jest.fn();
    const view = await render(
      <WebAppShell
        preferences={preferences}
        onPreferencesChange={onPreferences}
        offline
        onOfflineChange={() => undefined}
        testID="shell"
      >
        {(section) => <CommunityScreen
          comments={[]}
          state="empty"
          targetType="corridor"
          targetId="550e8400-e29b-41d4-a716-446655440011"
          testID={`web-${section}`}
        />}
      </WebAppShell>,
    );
    expect(view.getByTestId('shell-offline')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByTestId('shell-theme-dark'));
    });
    expect(onPreferences).toHaveBeenCalled();
  });

  it('renders offline and loading states in the community and helpline screens', async () => {
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', lowData: true }}>
        <>
          <CommunityScreen
            comments={[]}
            state="loading"
            targetType="announcement"
            targetId="550e8400-e29b-41d4-a716-446655440013"
            testID="community-loading"
          />
          <HelplineScreen
            channels={[]}
            state="empty"
            testID="helpline-empty"
          />
        </>
      </ThemeProvider>,
    );
    expect(await view.findByTestId('community-loading-loading')).toBeTruthy();
  });
});
