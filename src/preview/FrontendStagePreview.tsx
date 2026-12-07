import React, { useState } from 'react';
import { View } from 'react-native';
import type { DisplayPreferences } from '../client/types';
import { WebAppShell, type WebNavigationItem } from '../web/WebAppShell';

export interface FrontendStagePreviewProps {
  initialSection?: WebNavigationItem;
  initialOffline?: boolean;
}

export function FrontendStagePreview({
  initialSection = 'passenger',
  initialOffline = false,
}: FrontendStagePreviewProps) {
  const [preferences, setPreferences] = useState<DisplayPreferences>({
    theme: 'light',
    highContrast: false,
    lowData: false,
    reduceMotion: false,
  });
  const [offline, setOffline] = useState(initialOffline);

  return (
    <View testID="frontend-stage-preview" style={{ flex: 1 }}>
      <WebAppShell
        preferences={preferences}
        onPreferencesChange={setPreferences}
        initialSection={initialSection}
        offline={offline}
        onOfflineChange={setOffline}
        testID="frontend-shell"
      >
        {(section) => (
          <View testID={`stage-${section}`} />
        )}
      </WebAppShell>
    </View>
  );
}
