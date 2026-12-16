import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');
  const View = ({ children, ...props }: any) => React.createElement('View', props, children);
  const Text = ({ children, ...props }: any) => React.createElement('Text', props, children);
  const ScrollView = ({
    children,
    testID,
  }: {
    children?: React.ReactNode;
    testID?: string;
  }) => React.createElement('ScrollView', { testID }, children);
  const TextInput = (props: import('react-native').TextInputProps) =>
    React.createElement('TextInput', props);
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
    ScrollView,
    TextInput,
    Pressable,
    ActivityIndicator: (props: any) => React.createElement('ActivityIndicator', props),
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
    },
    Dimensions: {
      get: () => ({ width: 390, height: 844 }),
      addEventListener: () => ({ remove: () => undefined }),
    },
    PixelRatio: { getFontScale: () => 1, get: () => 1 },
    Platform: { OS: 'web', select: (values: any) => values.web ?? values.default },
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

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';

afterEach(async () => {
  await cleanup();
});
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { PassengerHubScreen } from '../../src/features/passenger/PassengerHubScreen';
import { DriverHubScreen } from '../../src/features/driver/DriverHubScreen';
import { BentoGrid } from '../../src/components/bento/BentoGrid';
import { BentoTile } from '../../src/components/bento/BentoTile';
import { SafeHeader } from '../../src/components/navigation/SafeHeader';
import { BottomNav } from '../../src/components/navigation/BottomNav';
import { touchTargets } from '../../src/theme/spacing';

describe('Adaptive passenger and driver Bento hubs', () => {
  it('covers passenger, driver, navigation, financial, offline, and baseline bento states', async () => {
    const idleBook = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', highContrast: true, lowData: true, reduceMotion: true }}>
        <SafeHeader
          title="KONA"
          leftAction={{ icon: <></>, label: 'Menu', onPress: () => undefined }}
          rightAction={{ icon: <></>, label: 'Profile', onPress: () => undefined }}
          testID="header"
        />
        <PassengerHubScreen
          tripState="idle_booking"
          bookingDraft={{
            pickup: 'Kakuma 3',
            destination: 'Kakuma Town Market',
            pickupCoordinates: { latitude: 3.75, longitude: 34.79 },
            destinationCoordinates: { latitude: 3.74, longitude: 34.8 },
            vehicleTier: 'BODA_BODA',
            terrainType: 'PAVED',
            orderMode: 'NORMAL',
          }}
          onBook={idleBook}
          testID="passenger"
        />
        <PassengerHubScreen
          tripState="in_progress"
          onBook={idleBook}
          testID="passenger-active"
        />
        <PassengerHubScreen
          tripState="queued_offline"
          displayState="offline"
          isOffline
          offlineQueuedCount={4}
          testID="passenger-offline"
        />
        <DriverHubScreen
          shiftOnline
          onShiftToggle={() => undefined}
          dispatchAvailable
          dispatchTitle="Airport Corridor Dispatch"
          dispatchSubtitle="[AUDIT_DEPENDENCY] Live dispatch details"
          finances={{
            grossFareMinor: 100000,
            platformCommissionMinor: 20000,
            netPayableMinor: 80000,
            openCashCommissionDebtMinor: 5000,
            payoutStatus: 'pending',
            currency: 'KES',
          }}
          testID="driver"
        />
        <BottomNav
          testID="bottom"
          items={[
            { key: 'home', label: 'Home', icon: <></>, active: true, onPress: () => undefined },
            { key: 'trips', label: 'Trips', icon: <></>, onPress: () => undefined },
          ]}
        />
        <BentoGrid width={320} testID="grid-320">
          <BentoTile title="One" testID="tile-one" />
          <BentoTile title="Two" testID="tile-two" />
        </BentoGrid>
      </ThemeProvider>,
    );
    fireEvent.press(view.getByTestId('passenger-book'));
    await waitFor(() => expect(idleBook).toHaveBeenCalledTimes(1));
    expect(view.queryByTestId('passenger-active-book')).toBeNull();
    expect(view.getByTestId('passenger-offline')).toBeTruthy();
    expect(view.getByTestId('driver')).toBeTruthy();
    expect(view.getByTestId('header')).toBeTruthy();
    expect(view.getByTestId('bottom')).toBeTruthy();
    expect(view.getByTestId('grid-320')).toBeTruthy();
    expect(touchTargets.minimum).toBe(48);
    expect(touchTargets.primaryMin).toBe(52);
    expect(touchTargets.primaryMax).toBe(56);
  });
});
