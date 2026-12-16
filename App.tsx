import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KonaFreshAppEntry } from './src/preview/kona-fresh-ui';

export default function App() {
  return (
    <SafeAreaProvider style={{ flex: 1 }}>
      <KonaFreshAppEntry />
    </SafeAreaProvider>
  );
}
