import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');
  const View = ({ children, ...props }: any) => React.createElement('View', props, children);
  const Text = ({ children, ...props }: any) => React.createElement('Text', props, children);
  const Pressable = ({ children, style, onPress, testID, accessibilityLabel, ...props }: any) =>
    React.createElement(
      'Pressable',
      {
        ...props,
        onPress,
        testID,
        accessibilityLabel,
        style: typeof style === 'function' ? style({ pressed: false }) : style,
      },
      typeof children === 'function' ? children({ pressed: false }) : children,
    );
  return {
    View,
    Text,
    Pressable,
    ActivityIndicator: (props: any) => React.createElement('ActivityIndicator', props),
    Appearance: {
      getColorScheme: () => 'dark',
      addChangeListener: () => ({ remove: () => undefined }),
    },
    StyleSheet: {
      create: (styles: any) => styles,
      flatten: (style: any) =>
        (Array.isArray(style)
          ? style.flat(Infinity).reduce(
              (acc: any, entry: any) =>
                entry && typeof entry === 'object' ? { ...acc, ...entry } : acc,
              {},
            )
          : style ?? {}),
    },
  };
});

import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { ConnectivityBanner } from '../../src/components/feedback/ConnectivityBanner';
import { SyncProgress } from '../../src/components/feedback/SyncProgress';
import { OutboxStatusCard } from '../../src/components/feedback/OutboxStatusCard';
import { MemoryOfflineStorageAdapter } from '../../src/storage/memory/memoryAdapter';
import { OfflineStore } from '../../src/client/offlineStore';

describe('offline feedback components', () => {
  it('shows offline/queued indicator and manual refresh', async () => {
    const onRefresh = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', highContrast: true, lowData: true, reduceMotion: true }}>
        <ConnectivityBanner
          isOffline
          queuedCount={3}
          onRefresh={onRefresh}
          testID="connectivity"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('connectivity').props.accessibilityLabel).toBe(
      'Offline. 3 queued operations.',
    );
    fireEvent.press(view.getByTestId('connectivity-retry'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('uses tabular queue counts and exposes sync progress', async () => {
    const view = await render(
      <ThemeProvider preferences={{ theme: 'light', lowData: false }}>
        <SyncProgress active pendingCount={7} lastSyncAt={1_700_000_000_000} testID="sync" />
      </ThemeProvider>,
    );
    expect(view.getByTestId('sync').props.accessibilityLabel).toBe('Sync in progress');
  });

  it('renders 401 reauthentication and terminal failed inspection actions', async () => {
    const reauth = jest.fn();
    const inspect = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', highContrast: true, lowData: true, reduceMotion: true }}>
        <OutboxStatusCard
          state="offline"
          reauthenticationRequired
          onReauthenticate={reauth}
          testID="auth-card"
        />
        <OutboxStatusCard
          state="error"
          failedCount={2}
          lastError="Terminal validation failed."
          onInspectFailed={inspect}
          testID="failed-card"
        />
      </ThemeProvider>,
    );
    fireEvent.press(view.getByTestId('auth-card-reauth'));
    fireEvent.press(view.getByTestId('failed-card-inspect'));
    expect(reauth).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it('supports outbox manual retry', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    await storage.addOutbox({
      sequence: 1,
      idempotency_key: 'retry-key-aaaaaaaaaaaaaaaaaaaaaaaa',
      method: 'POST',
      url: '/api/v1/sync/action',
      body: { action_type: 'CREATE_TRIP' },
      state: 'failed',
      retry_count: 3,
      created_at: 1,
      updated_at: 1,
      next_attempt_at: null,
      last_error: 'Terminal validation failed.',
    });
    const store = new OfflineStore({
      storage,
      apiClient: {
        post: async () => ({ status: 'ok' }),
        put: async () => ({ status: 'ok' }),
        patch: async () => ({ status: 'ok' }),
        delete: async () => ({ status: 'ok' }),
      },
    });
    await expect(store.manualRetry()).resolves.toBe(1);
    const retried = await storage.getOutbox(
      'retry-key-aaaaaaaaaaaaaaaaaaaaaaaa',
    );
    expect(retried?.state).toBe('pending');
    expect(retried?.retry_count).toBe(0);
  });
});
