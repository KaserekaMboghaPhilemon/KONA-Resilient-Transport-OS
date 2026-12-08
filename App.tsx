import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FrontendStagePreview } from './src/preview/FrontendStagePreview';

export default function App() {
  return (
    <SafeAreaProvider style={{ flex: 1 }}>
      <FrontendStagePreview />
    </SafeAreaProvider>
  );
}
