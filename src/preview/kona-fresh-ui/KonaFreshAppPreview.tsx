import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { generateIdempotencyKey } from '../../client/idempotency';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { typography } from '../../theme/typography';
import type { ThemePreferences } from '../../theme/tokens';
import { base45Encode, utf8Encode } from '../../utils/TelephonyBridge';
import {
  speechLanguage,
  speakPassengerText,
} from '../../features/passenger/voiceAssist';

type ApprovedRole = 'passenger' | 'driver' | 'admin';
type AuthMode = 'sign-up' | 'sign-in';
type Page = 'entry' | 'auth' | 'approval' | 'dashboard';
type DashboardTab = 'home' | 'activity' | 'inbox' | 'profile';
type VoiceTarget = 'pickup' | 'destination';
type VoiceFallback = 'sms' | 'ussd' | 'base45';

interface LocationPath {
  county: string;
  community: string;
  site: string;
  zone: string;
  block: string;
}

interface OutboxItem {
  idempotencyKey: string;
  kind: 'ride' | 'voice-note';
  attachmentRef?: string;
  createdAt: number;
  durationSeconds?: number;
  receipt: 'Queued — not yet sent' | 'Delivered' | 'Read';
}

interface FreshPreviewProps {
  preferences: ThemePreferences;
  onPreferencesChange: (preferences: ThemePreferences) => void;
}

const VEHICLE_TIERS = [
  'Boda-Boda',
  'Small Car-Taxi',
  'Minibus/Bus',
  'Cargo-Lorry',
] as const;
const TERRAINS = ['Paved', 'Gravel', 'Mud track'] as const;
const ID_TYPES = [
  'National ID',
  'Refugee ID / Manifest No.',
  'Passport',
] as const;
const COPY: Record<string, { heading: string; route: string; fare: string }> = {
  en: {
    heading: 'Your ride, your way.',
    route: 'Pickup at Kakuma Refugee Camp, Kakuma 3, Zone 2.',
    fare: 'Preview fare: 450 Kenyan shillings.',
  },
  sw: {
    heading: 'Safari yako, kwa njia yako.',
    route: 'Panda Kakuma Refugee Camp, Kakuma 3, Zone 2.',
    fare: 'Nauli ya mfano: shilingi 450 za Kenya.',
  },
  lg: {
    heading: 'Olugendo lwo, mu ngeri yo.',
    route: 'W’oggyukira Kakuma Refugee Camp, Kakuma 3, Zone 2.',
    fare: 'Ssente ez’ekyokulabirako: 450 Kenyan shillings.',
  },
};

const DEFAULT_LOCATION: LocationPath = {
  county: 'Turkana County',
  community: 'Kakuma Refugee Camp',
  site: 'Kakuma 3',
  zone: 'Zone 2',
  block: 'Block A',
};
const LOCATION_LEVELS: Array<keyof LocationPath> = [
  'county',
  'community',
  'site',
  'zone',
  'block',
];
const LOCATION_LEVEL_LABELS: Record<keyof LocationPath, string> = {
  county: 'County',
  community: 'Community / camp',
  site: 'Site',
  zone: 'Zone',
  block: 'Block',
};

export default function KonaFreshAppPreview() {
  const [preferences, setPreferences] = useState<ThemePreferences>({
    theme: 'light',
    highContrast: false,
    lowData: false,
    reduceMotion: false,
  });
  return (
    <ThemeProvider preferences={preferences}>
      <FreshPreview
        preferences={preferences}
        onPreferencesChange={setPreferences}
      />
    </ThemeProvider>
  );
}

function FreshPreview({
  preferences,
  onPreferencesChange,
}: FreshPreviewProps) {
  const { theme } = useTheme();
  const [page, setPage] = useState<Page>('entry');
  const [authMode, setAuthMode] = useState<AuthMode>('sign-up');
  const [role, setRole] = useState<ApprovedRole | null>(null);
  const [selectedRole, setSelectedRole] = useState<ApprovedRole | null>(null);
  const [tab, setTab] = useState<DashboardTab>('home');
  const [offline, setOffline] = useState(false);
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState('');
  const [authError, setAuthError] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [address, setAddress] = useState('');
  const [idType, setIdType] = useState<(typeof ID_TYPES)[number]>('National ID');
  const [idNumber, setIdNumber] = useState('');
  const [plate, setPlate] = useState('');
  const [chassis, setChassis] = useState('');
  const [licence, setLicence] = useState('');
  const [vehicleTier, setVehicleTier] =
    useState<(typeof VEHICLE_TIERS)[number]>('Boda-Boda');
  const [terrain, setTerrain] = useState<(typeof TERRAINS)[number]>('Paved');
  const [adminCode, setAdminCode] = useState('');
  const [pickup, setPickup] = useState<LocationPath>(DEFAULT_LOCATION);
  const [destination, setDestination] = useState<LocationPath>({
    ...DEFAULT_LOCATION,
    site: 'Kakuma 1',
    zone: 'Zone 1',
    block: 'Block C',
  });
  const [pickupCoordinates, setPickupCoordinates] = useState({
    latitude: '-1.2500',
    longitude: '34.7500',
  });
  const [destinationCoordinates, setDestinationCoordinates] = useState({
    latitude: '-1.2600',
    longitude: '34.7600',
  });
  const [confirmedPoints, setConfirmedPoints] = useState<Set<VoiceTarget>>(
    new Set(),
  );
  const [openLocation, setOpenLocation] = useState<VoiceTarget | null>(null);
  const [voiceTarget, setVoiceTarget] = useState<VoiceTarget>('pickup');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceConfidence, setVoiceConfidence] = useState<number | null>(null);
  const [voiceError, setVoiceError] = useState('');
  const [manualVoiceEntry, setManualVoiceEntry] = useState(false);
  const [locale, setLocale] = useState<'en' | 'sw' | 'lg'>('en');
  const [quoteReady, setQuoteReady] = useState(false);
  const [cueUpdatedAt, setCueUpdatedAt] = useState(Date.now());
  const [cueNow, setCueNow] = useState(Date.now());
  const [fallback, setFallback] = useState<VoiceFallback | null>(null);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [noteSecondsInput, setNoteSecondsInput] = useState('30');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recording, setRecording] = useState(false);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [sttStatus, setSttStatus] = useState('');
  const [sttErrorStatus, setSttErrorStatus] = useState<'422' | '429' | '503' | null>(
    null,
  );
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const recognitionRef = useRef<BrowserRecognition | null>(null);

  const validPoints = confirmedPoints.size === 2;
  const cueIsStale = cueNow - cueUpdatedAt > 120_000;

  useEffect(() => {
    const timer = setInterval(() => setCueNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      try {
        recognitionRef.current?.stop();
      } catch (error) {
        console.warn('[KONA preview] Voice recognition cleanup failed.', error);
      }
    },
    [],
  );

  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => {
      setRecordingSeconds((seconds) => {
        const maximum = parseNoteDuration(noteSecondsInput);
        if (seconds + 1 >= maximum) {
          setRecording(false);
          return maximum;
        }
        return seconds + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [noteSecondsInput, recording]);

  const beginAuth = (mode: AuthMode, nextRole?: ApprovedRole) => {
    setAuthMode(mode);
    setSelectedRole(role ?? nextRole ?? null);
    setAuthError('');
    setNotice('');
    setPage('auth');
  };

  const signOut = () => {
    setRole(null);
    setSelectedRole(null);
    setTab('home');
    setPage('entry');
    setExpired(false);
    setNotice('Signed out. Your offline outbox is still preserved.');
  };

  const completeSignIn = () => {
    if (!selectedRole) {
      setAuthError('Choose an approved role to continue.');
      return;
    }
    if (role && role !== selectedRole) {
      setAuthError(`This session is locked to ${role}. Sign out before choosing another role.`);
      return;
    }
    if (!email.trim() || !password.trim()) {
      setAuthError('Enter your email or phone and password to continue.');
      return;
    }
    if (selectedRole === 'admin' && adminCode.trim() !== 'KONA-ADMIN-DEMO') {
      setAuthError('Admin preview requires the local demo access code.');
      return;
    }
    setRole(selectedRole);
    setPage('dashboard');
    setTab('home');
    setAuthError('');
    setNotice(`Signed in as ${roleLabel(selectedRole)} · isolated UI preview.`);
  };

  const submitSignUp = () => {
    if (!selectedRole) {
      setAuthError('Choose Passenger or Driver to create a preview profile.');
      return;
    }
    const commonFields = [name, email, password, address, idNumber];
    const driverFields = selectedRole === 'driver' ? [plate, chassis, licence] : [];
    if ([...commonFields, ...driverFields].some((value) => !value.trim())) {
      setAuthError('Complete each required field before requesting approval.');
      return;
    }
    setAuthError('');
    setPage('approval');
  };

  const approvePreviewRole = () => {
    if (!selectedRole || selectedRole === 'admin') return;
    setRole(selectedRole);
    setPage('dashboard');
    setTab('home');
    setNotice(`${roleLabel(selectedRole)} preview approved. Role is now locked.`);
  };

  const triggerQuote = () => {
    if (!validPoints) {
      setNotice('Confirm valid pickup and destination coordinates before requesting a quote.');
      return;
    }
    if (offline) {
      setNotice('Live quotes require connectivity. No quote request was sent.');
      return;
    }
    setQuoteReady(true);
    setNotice('Preview quote only · no backend request was sent.');
  };

  const requestRide = () => {
    if (!validPoints) {
      setNotice('Confirm both coordinate pins before requesting a ride.');
      return;
    }
    if (offline) {
      try {
        const idempotencyKey = generateIdempotencyKey();
        setOutbox((items) =>
          items.some((item) => item.idempotencyKey === idempotencyKey)
            ? items
            : [
                ...items,
                {
                  idempotencyKey,
                  kind: 'ride',
                  createdAt: Date.now(),
                  receipt: 'Queued — not yet sent',
                },
              ],
        );
        setNotice('Queued — not yet sent. Ride request is preserved in the preview outbox.');
      } catch (error) {
        setNotice(
          error instanceof Error ? error.message : 'Unable to queue the preview ride request.',
        );
      }
      return;
    }
    setNotice('Preview ride request created locally · no backend request was sent.');
  };

  const setLocationValue = (
    target: VoiceTarget,
    level: keyof LocationPath,
    value: string,
  ) => {
    const setter = target === 'pickup' ? setPickup : setDestination;
    setter((current) => resetLocationPath(current, level, value));
    setConfirmedPoints((current) => {
      const next = new Set(current);
      next.delete(target);
      return next;
    });
    setQuoteReady(false);
  };

  const confirmCoordinates = (target: VoiceTarget) => {
    const coordinates = target === 'pickup' ? pickupCoordinates : destinationCoordinates;
    const latitude = Number(coordinates.latitude);
    const longitude = Number(coordinates.longitude);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      setNotice('Enter valid latitude and longitude values to confirm this pin.');
      return;
    }
    setConfirmedPoints((current) => new Set(current).add(target));
    setNotice(`${target === 'pickup' ? 'Pickup' : 'Destination'} pin confirmed.`);
  };

  const changeCoordinates = (
    target: VoiceTarget,
    coordinates: { latitude: string; longitude: string },
  ) => {
    if (target === 'pickup') setPickupCoordinates(coordinates);
    else setDestinationCoordinates(coordinates);
    setConfirmedPoints((current) => {
      const next = new Set(current);
      next.delete(target);
      return next;
    });
    setQuoteReady(false);
  };

  const startVoiceSession = (target: VoiceTarget) => {
    try {
      recognitionRef.current?.stop();
    } catch (error) {
      setVoiceError(
        error instanceof Error ? error.message : 'Unable to stop the previous voice session.',
      );
    }
    setVoiceTarget(target);
    setVoiceTranscript('');
    setVoiceConfidence(null);
    setVoiceError('');
    setManualVoiceEntry(false);
    const Recognition = getBrowserRecognition();
    if (!Recognition) {
      setManualVoiceEntry(true);
      setVoiceError('Speech recognition is not available here. Type the place manually.');
      return;
    }
    const recognition = new Recognition();
    recognition.lang = speechLanguage(locale);
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const result = event.results[0]?.[0];
      if (!result) {
        setVoiceError('No speech was captured. Re-record or type the place.');
        return;
      }
      const confidence = result.confidence;
      setVoiceTranscript(result.transcript);
      setVoiceConfidence(
        typeof confidence === 'number' && confidence >= 0 && confidence <= 1
          ? confidence
          : 0,
      );
      setManualVoiceEntry(false);
    };
    recognition.onerror = (event) => {
      setVoiceError(`Voice session failed (${event.error}). Type the place instead.`);
      setManualVoiceEntry(true);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (error) {
      recognitionRef.current = null;
      setVoiceError(error instanceof Error ? error.message : 'Unable to start voice capture.');
      setManualVoiceEntry(true);
    }
  };

  const applyVoiceTranscript = () => {
    const transcript = voiceTranscript.trim();
    if (!transcript) {
      setVoiceError('Enter or recognize a place name before confirming.');
      return;
    }
    const target = voiceTarget;
    const setter = target === 'pickup' ? setPickup : setDestination;
    setter((current) => ({ ...current, block: transcript }));
    setConfirmedPoints((current) => {
      const next = new Set(current);
      next.delete(target);
      return next;
    });
    setVoiceError('');
    setNotice(`${target === 'pickup' ? 'Pickup' : 'Destination'} text applied. Confirm its coordinates before quoting.`);
  };

  const readRouteAndFare = () => {
    if (cueIsStale) {
      setSttStatus('Pickup cue is stale. Refresh it before listening.');
      return;
    }
    const message = `${COPY[locale].heading} ${COPY[locale].route} ${COPY[locale].fare}`;
    const started = speakPassengerText(
      message,
      speechLanguage(locale),
      () => setSttStatus('Route and fare readout complete.'),
      () => setSttStatus('Text-to-speech playback failed.'),
    );
    if (!started) setSttStatus('Text-to-speech is not available on this device.');
  };

  const finishVoiceNote = async () => {
    if (recordingSeconds < 1) {
      setNoteError('Voice notes must be at least one second long.');
      return;
    }
    setRecording(false);
    setNoteBusy(true);
    setNoteError('');
    await new Promise<void>((resolve) => setTimeout(resolve, 350));
    try {
      const attachmentRef = `att_${generateIdempotencyKey().slice(0, 24)}`;
      const idempotencyKey = generateIdempotencyKey();
      setOutbox((items) =>
        items.some((item) => item.idempotencyKey === idempotencyKey)
          ? items
          : [
              ...items,
              {
                idempotencyKey,
                kind: 'voice-note',
                attachmentRef,
                createdAt: Date.now(),
                durationSeconds: recordingSeconds,
                receipt: 'Queued — not yet sent',
              },
            ],
      );
      setNotice('Voice-note reference queued. Audio was not captured or uploaded in this preview.');
      setRecordingSeconds(0);
    } catch (error) {
      setNoteError(
        error instanceof Error ? error.message : 'Unable to create the preview voice-note reference.',
      );
    } finally {
      setNoteBusy(false);
    }
  };

  const setReceipt = (idempotencyKey: string, receipt: 'Delivered' | 'Read') => {
    setOutbox((items) =>
      items.map((item) =>
        item.idempotencyKey === idempotencyKey ? { ...item, receipt } : item,
      ),
    );
  };

  const renderDashboardContent = () => {
    if (role === 'passenger' && tab === 'home') {
      return (
        <>
          <Surface>
            <Text style={[typography.heading, { color: theme.textPrimary }]}>
              {COPY[locale].heading}
            </Text>
            <Text style={[typography.body, { color: theme.textSecondary, marginTop: 4 }]}>
              Ride options built for your route and connectivity.
            </Text>
            <LocationSelector
              label="Pickup"
              target="pickup"
              value={pickup}
              expanded={openLocation === 'pickup'}
              confirmed={confirmedPoints.has('pickup')}
              coordinates={pickupCoordinates}
              onChangeCoordinates={(coordinates) => changeCoordinates('pickup', coordinates)}
              onToggle={() => setOpenLocation(openLocation === 'pickup' ? null : 'pickup')}
              onSelect={setLocationValue}
              onConfirm={confirmCoordinates}
            />
            <LocationSelector
              label="Destination"
              target="destination"
              value={destination}
              expanded={openLocation === 'destination'}
              confirmed={confirmedPoints.has('destination')}
              coordinates={destinationCoordinates}
              onChangeCoordinates={(coordinates) =>
                changeCoordinates('destination', coordinates)
              }
              onToggle={() =>
                setOpenLocation(openLocation === 'destination' ? null : 'destination')
              }
              onSelect={setLocationValue}
              onConfirm={confirmCoordinates}
            />
            <Text style={[typography.label, { color: theme.textPrimary, marginTop: 14 }]}>
              Vehicle
            </Text>
            <ChoiceGroup
              values={VEHICLE_TIERS}
              selected={vehicleTier}
              onSelect={setVehicleTier}
              testID="fresh-vehicle"
            />
            <Text style={[typography.label, { color: theme.textPrimary, marginTop: 12 }]}>
              Terrain
            </Text>
            <ChoiceGroup
              values={TERRAINS}
              selected={terrain}
              onSelect={setTerrain}
              testID="fresh-terrain"
            />
            <ActionButton
              label="Get preview quote"
              onPress={triggerQuote}
              disabled={!validPoints || offline}
              testID="fresh-quote"
            />
            {quoteReady ? (
              <View
                testID="fresh-quote-card"
                style={[styles.inset, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}
              >
                <Text style={[typography.label, { color: theme.textPrimary }]}>
                  Preview fare · KES 450
                </Text>
                <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 4 }]}>
                  Quote is illustrative only; no backend request was sent.
                </Text>
                <ActionButton
                  label={offline ? 'Queue ride request' : 'Request preview ride'}
                  onPress={requestRide}
                  testID="fresh-request-ride"
                />
              </View>
            ) : null}
          </Surface>
          <Surface>
            <Text style={[typography.title, { color: theme.textPrimary }]}>
              Voice route assist
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 4 }]}>
              Pickup and destination are separate voice sessions. Review text and confirm the map pin yourself.
            </Text>
            <View style={styles.row}>
              <ActionButton
                label="Speak pickup"
                tone="secondary"
                onPress={() => startVoiceSession('pickup')}
                testID="fresh-voice-pickup"
              />
              <ActionButton
                label="Speak destination"
                tone="secondary"
                onPress={() => startVoiceSession('destination')}
                testID="fresh-voice-destination"
              />
            </View>
            <View style={[styles.inset, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]}>
              <Text style={[typography.label, { color: theme.textPrimary }]}>
                {voiceTarget === 'pickup' ? 'Pickup transcript' : 'Destination transcript'}
              </Text>
              <TextInput
                accessibilityLabel="Voice transcript for manual review"
                value={voiceTranscript}
                onChangeText={setVoiceTranscript}
                editable={manualVoiceEntry || voiceConfidence !== null}
                placeholder="Recognized words appear here for review"
                placeholderTextColor={theme.textSecondary}
                testID="fresh-voice-transcript"
                style={[styles.input, { backgroundColor: theme.surface, borderColor: theme.border, color: theme.textPrimary }]}
              />
              {voiceConfidence !== null ? (
                <Text style={[typography.caption, { color: theme.textSecondary }]}>
                  {`STT confidence ${voiceConfidence.toFixed(2)} / 1.00`}
                </Text>
              ) : null}
              {voiceConfidence !== null && voiceConfidence < 0.65 ? (
                <View style={styles.row}>
                  <ActionButton
                    label="Re-record"
                    tone="secondary"
                    onPress={() => startVoiceSession(voiceTarget)}
                    testID="fresh-voice-rerecord"
                  />
                  <ActionButton
                    label="Type Manually"
                    tone="secondary"
                    onPress={() => setManualVoiceEntry(true)}
                    testID="fresh-voice-manual"
                  />
                </View>
              ) : null}
              {voiceError ? <InlineAlert message={voiceError} testID="fresh-voice-error" /> : null}
              {(voiceTranscript || manualVoiceEntry) ? (
                <ActionButton
                  label="Confirm transcript"
                  onPress={applyVoiceTranscript}
                  testID="fresh-voice-confirm"
                />
              ) : null}
            </View>
            <Text style={[typography.label, { color: theme.textPrimary, marginTop: 14 }]}>
              Audio language
            </Text>
            <ChoiceGroup
              values={['en', 'sw', 'lg'] as const}
              selected={locale}
              onSelect={setLocale}
              testID="fresh-locale"
            />
            <ActionButton
              label="Read route and fare aloud"
              tone="secondary"
              onPress={readRouteAndFare}
              disabled={cueIsStale}
              testID="fresh-route-readout"
            />
            {sttStatus ? <InlineAlert message={sttStatus} testID="fresh-tts-status" /> : null}
          </Surface>
          <PickupCueCard
            stale={cueIsStale}
            updatedAt={cueUpdatedAt}
            fallback={fallback}
            onRefresh={() => {
              setCueUpdatedAt(Date.now());
              setCueNow(Date.now());
              setFallback(null);
            }}
            onFallback={setFallback}
          />
        </>
      );
    }
    if (role === 'driver' && tab === 'home') {
      return (
        <>
          <Surface>
            <Text style={[typography.heading, { color: theme.textPrimary }]}>Driver dashboard</Text>
            <Text style={[typography.body, { color: theme.textSecondary, marginTop: 4 }]}>
              Your approved role is locked to Driver.
            </Text>
            <Readout label="Vehicle" value={`${vehicleTier} · ${plate || 'Plate not set'}`} />
            <Readout label="Terrain preference" value={terrain} />
            <Readout label="Driving licence" value={licence || 'Preview profile'} />
            <ActionButton
              label={offline ? 'Go online' : 'Go offline'}
              tone="secondary"
              onPress={() => setOffline((value) => !value)}
              testID="fresh-driver-shift"
            />
            <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 8 }]}>
              Dispatch, earnings and telemetry are preview-only. No location is shared.
            </Text>
          </Surface>
          <PickupCueCard
            stale={cueIsStale}
            updatedAt={cueUpdatedAt}
            fallback={fallback}
            onRefresh={() => {
              setCueUpdatedAt(Date.now());
              setCueNow(Date.now());
              setFallback(null);
            }}
            onFallback={setFallback}
          />
        </>
      );
    }
    if (role === 'admin' && tab === 'home') {
      return (
        <Surface>
          <Text style={[typography.heading, { color: theme.textPrimary }]}>Admin operations</Text>
          <Text style={[typography.body, { color: theme.textSecondary, marginTop: 4 }]}>
            Restricted admin preview. Role switching is locked until sign out.
          </Text>
          <Readout label="Dispatch queue" value="No live backend data" />
          <Readout label="Outbox" value={`${outbox.length} local preview items`} />
          <Readout label="Access" value="Admin · preview access code accepted" />
        </Surface>
      );
    }
    if (tab === 'activity') {
      return (
        <Surface>
          <Text style={[typography.heading, { color: theme.textPrimary }]}>
            {role === 'driver' ? 'Trips' : role === 'admin' ? 'Queues' : 'Activity'}
          </Text>
          <Readout label="Status" value="No live trips or queue data in this preview." />
          <Readout label="Outbox items" value={`${outbox.length}`} />
        </Surface>
      );
    }
    if (tab === 'inbox') {
      return (
        <VoiceNotes
          privacyConsent={privacyConsent}
          onPrivacyConsent={setPrivacyConsent}
          secondsInput={noteSecondsInput}
          onSecondsInput={setNoteSecondsInput}
          elapsed={recordingSeconds}
          recording={recording}
          noteBusy={noteBusy}
          noteError={noteError}
          sttErrorStatus={sttErrorStatus}
          outbox={outbox}
          onStart={() => {
            const duration = Number(noteSecondsInput);
            if (!privacyConsent) {
              setNoteError('Confirm the voice-note privacy notice before recording.');
              return;
            }
            if (!Number.isInteger(duration) || duration < 1 || duration > 300) {
              setNoteError('Choose a voice-note duration from 1 to 300 seconds.');
              return;
            }
            setNoteError('');
            setRecordingSeconds(0);
            setRecording(true);
          }}
          onFinish={() => void finishVoiceNote()}
          onReceipt={setReceipt}
          onSttErrorStatus={setSttErrorStatus}
          onRetryVoiceNote={(idempotencyKey) => {
            const existing = outbox.find((item) => item.idempotencyKey === idempotencyKey);
            if (existing) {
              setNotice(`Retry keeps the existing Idempotency-Key ${idempotencyKey.slice(0, 12)}…; no upload was sent.`);
            }
          }}
        />
      );
    }
    return (
      <Surface>
        <Text style={[typography.heading, { color: theme.textPrimary }]}>Profile & preferences</Text>
        <Readout label="Role" value={role ? roleLabel(role) : 'Guest'} />
        <Readout label="Session" value={expired ? '401 Session Expired' : 'Preview session active'} />
        <Text style={[typography.label, { color: theme.textPrimary, marginTop: 14 }]}>Display</Text>
        <View style={styles.row}>
          <ActionButton
            label="Light"
            tone={preferences.theme === 'light' ? 'primary' : 'secondary'}
            onPress={() => onPreferencesChange({ ...preferences, theme: 'light' })}
            testID="fresh-theme-light"
          />
          <ActionButton
            label="Dark"
            tone={preferences.theme === 'dark' ? 'primary' : 'secondary'}
            onPress={() => onPreferencesChange({ ...preferences, theme: 'dark' })}
            testID="fresh-theme-dark"
          />
        </View>
        <View style={styles.row}>
          <ActionButton
            label={`High-Contrast: ${preferences.highContrast ? 'On' : 'Off'}`}
            tone="secondary"
            onPress={() => onPreferencesChange({ ...preferences, highContrast: !preferences.highContrast })}
            testID="fresh-high-contrast"
          />
          <ActionButton
            label={`Reduce Motion (0ms): ${preferences.reduceMotion ? 'On' : 'Off'}`}
            tone="secondary"
            onPress={() => onPreferencesChange({ ...preferences, reduceMotion: !preferences.reduceMotion })}
            testID="fresh-reduce-motion"
          />
        </View>
        <ActionButton
          label={`Offline mode: ${offline ? 'On' : 'Off'}`}
          tone="secondary"
          onPress={() => setOffline((value) => !value)}
          testID="fresh-offline"
        />
        <Readout label="Offline outbox" value={`${outbox.length} preserved preview items`} />
        <ActionButton
          label="Simulate 401 Session Expired"
          tone="secondary"
          onPress={() => setExpired(true)}
          testID="fresh-simulate-401"
        />
        <ActionButton label="Sign out" tone="secondary" onPress={signOut} testID="fresh-sign-out" />
        <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 8 }]}>
          Sign out clears the role lock; it does not clear outbox items.
        </Text>
      </Surface>
    );
  };

  const backAction = () => {
    if (page === 'auth' || page === 'approval') {
      setPage(page === 'approval' ? 'auth' : 'entry');
      return;
    }
    if (page === 'dashboard') signOut();
  };

  return (
    <View testID="kona-fresh-preview" style={{ flex: 1, backgroundColor: theme.canvas }}>
      <View style={[styles.topBar, { borderBottomColor: theme.border, backgroundColor: theme.surface }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={backAction}
          testID="fresh-back"
          style={[styles.backButton, { borderColor: theme.border }]}
        >
          <Text style={[typography.title, { color: theme.textPrimary }]}>←</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[typography.title, { color: theme.textPrimary }]}>KONA</Text>
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            {role ? `${roleLabel(role)} · preview` : 'Fresh mobile UI preview'}
          </Text>
        </View>
        {page === 'dashboard' ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: offline }}
            onPress={() => setOffline((value) => !value)}
            testID="fresh-connectivity"
            style={[styles.statusButton, { borderColor: theme.border }]}
          >
            <Text style={[typography.caption, { color: offline ? theme.warning : theme.success }]}>
              {offline ? 'Offline' : 'Online'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View
        testID="fresh-preview-notice"
        style={[styles.previewNotice, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]}
      >
        <Text style={[typography.caption, { color: theme.textSecondary }]}>
          Isolated preview · no account, quote, dispatch, delivery or receipt is sent to a backend.
        </Text>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: spacing.x4, paddingBottom: 112, gap: spacing.x3 }}
        keyboardShouldPersistTaps="handled"
      >
        {page === 'entry' ? (
          <Surface>
            <View style={[styles.heroMark, { backgroundColor: theme.primary }]}>
              <Text style={[typography.heading, { color: theme.textInverse }]}>K</Text>
            </View>
            <Text style={[typography.heading, { color: theme.textPrimary, marginTop: 16 }]}>
              Get there with confidence.
            </Text>
            <Text style={[typography.body, { color: theme.textSecondary, marginTop: 6 }]}>
              Accessible rides for connected and low-connectivity communities.
            </Text>
            <ActionButton
              label="Sign Up"
              onPress={() => beginAuth('sign-up')}
              testID="fresh-sign-up"
            />
            <ActionButton
              label="Sign In"
              tone="secondary"
              onPress={() => beginAuth('sign-in')}
              testID="fresh-sign-in"
            />
            <ActionButton
              label="Use as Guest"
              tone="secondary"
              onPress={() => {
                setRole('passenger');
                setSelectedRole('passenger');
                setPage('dashboard');
                setTab('home');
                setNotice('Guest access is locked to the passenger dashboard.');
              }}
              testID="fresh-use-guest"
            />
            <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 8 }]}>
              Guest access is passenger-only. Driver and Admin dashboards require role-specific sign in or approval.
            </Text>
          </Surface>
        ) : null}

        {page === 'auth' ? (
          <Surface>
            <Text style={[typography.heading, { color: theme.textPrimary }]}>
              {authMode === 'sign-up' ? 'Create your account' : 'Sign in'}
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 4 }]}>
              {authMode === 'sign-up'
                ? 'Select one role. Your approved dashboard will stay role-locked.'
                : 'Choose the role attached to your account.'}
            </Text>
            <Text style={[typography.label, { color: theme.textPrimary, marginTop: 14 }]}>Role</Text>
            <View style={styles.row}>
              <ActionButton
                label="Passenger"
                tone={selectedRole === 'passenger' ? 'primary' : 'secondary'}
                onPress={() => {
                  if (role && role !== 'passenger') return;
                  setSelectedRole('passenger');
                  setAuthError('');
                }}
                disabled={Boolean(role && role !== 'passenger')}
                testID="fresh-role-passenger"
              />
              <ActionButton
                label="Driver"
                tone={selectedRole === 'driver' ? 'primary' : 'secondary'}
                onPress={() => {
                  if (role && role !== 'driver') return;
                  setSelectedRole('driver');
                  setAuthError('');
                }}
                disabled={Boolean(role && role !== 'driver')}
                testID="fresh-role-driver"
              />
            </View>
            {authMode === 'sign-in' ? (
              <ActionButton
                label="Admin preview sign in"
                tone="secondary"
                onPress={() => {
                  if (role && role !== 'admin') return;
                  setSelectedRole('admin');
                }}
                disabled={Boolean(role && role !== 'admin')}
                testID="fresh-role-admin"
              />
            ) : null}
            {authMode === 'sign-up' ? (
              <>
                <Field label="Full name" value={name} onChangeText={setName} testID="fresh-name" />
                <Field label="Email or phone" value={email} onChangeText={setEmail} testID="fresh-email" />
                <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry testID="fresh-password" />
                <Field
                  label="Residential / camp address"
                  value={address}
                  onChangeText={setAddress}
                  placeholder="Camp, zone, block or neighborhood"
                  testID="fresh-address"
                />
                <Text style={[typography.label, { color: theme.textPrimary, marginTop: 10 }]}>ID type</Text>
                <ChoiceGroup
                  values={ID_TYPES}
                  selected={idType}
                  onSelect={setIdType}
                  testID="fresh-id-type"
                />
                <Field label="ID / manifest number" value={idNumber} onChangeText={setIdNumber} testID="fresh-id-number" />
                {selectedRole === 'driver' ? (
                  <>
                    <Field label="Vehicle number plate" value={plate} onChangeText={setPlate} testID="fresh-plate" />
                    <Field label="Vehicle chassis number" value={chassis} onChangeText={setChassis} testID="fresh-chassis" />
                    <Field label="Driving licence number" value={licence} onChangeText={setLicence} testID="fresh-licence" />
                    <Text style={[typography.label, { color: theme.textPrimary, marginTop: 10 }]}>Vehicle tier</Text>
                    <ChoiceGroup
                      values={VEHICLE_TIERS}
                      selected={vehicleTier}
                      onSelect={setVehicleTier}
                      testID="fresh-signup-vehicle"
                    />
                    <Text style={[typography.label, { color: theme.textPrimary, marginTop: 10 }]}>Terrain</Text>
                    <ChoiceGroup
                      values={TERRAINS}
                      selected={terrain}
                      onSelect={setTerrain}
                      testID="fresh-signup-terrain"
                    />
                  </>
                ) : null}
                <ActionButton
                  label="Submit for role approval"
                  onPress={submitSignUp}
                  testID="fresh-submit-signup"
                />
              </>
            ) : (
              <>
                <Field label="Email or phone" value={email} onChangeText={setEmail} testID="fresh-email" />
                <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry testID="fresh-password" />
                {selectedRole === 'admin' ? (
                  <Field
                    label="Admin preview access code"
                    value={adminCode}
                    onChangeText={setAdminCode}
                    secureTextEntry
                    placeholder="KONA-ADMIN-DEMO"
                    testID="fresh-admin-code"
                  />
                ) : null}
                <ActionButton
                  label="Continue to role dashboard"
                  onPress={completeSignIn}
                  testID="fresh-complete-signin"
                />
              </>
            )}
            {role ? (
              <InlineAlert
                message={`Session role lock: ${roleLabel(role)}. Sign out before changing roles.`}
                testID="fresh-role-lock"
              />
            ) : null}
            {authError ? <InlineAlert message={authError} testID="fresh-auth-error" /> : null}
          </Surface>
        ) : null}

        {page === 'approval' ? (
          <Surface>
            <Text style={[typography.heading, { color: theme.textPrimary }]}>
              Approval required
            </Text>
            <Text style={[typography.body, { color: theme.textSecondary, marginTop: 8 }]}>
              {roleLabel(selectedRole)} profile ready for review. Approval is simulated in this isolated preview.
            </Text>
            <Readout label="Residential / camp address" value={address} />
            <Readout label="ID type" value={idType} />
            {selectedRole === 'driver' ? (
              <Readout label="Vehicle" value={`${vehicleTier} · ${plate}`} />
            ) : null}
            <ActionButton
              label={`Approve ${roleLabel(selectedRole)} preview`}
              onPress={approvePreviewRole}
              testID="fresh-approve-role"
            />
            <ActionButton
              label="Return to profile"
              tone="secondary"
              onPress={() => setPage('auth')}
              testID="fresh-approval-back"
            />
          </Surface>
        ) : null}

        {page === 'dashboard' ? (
          <>
            <View style={[styles.dashboardHeading, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[typography.heading, { color: theme.textPrimary }]}>
                {role === 'passenger'
                  ? tab === 'home' ? 'Where to?' : tab === 'inbox' ? 'Messages' : tab === 'activity' ? 'Your activity' : 'Your profile'
                  : role === 'driver'
                    ? tab === 'home' ? 'Your shift' : tab === 'inbox' ? 'Messages' : tab === 'activity' ? 'Your trips' : 'Driver profile'
                    : tab === 'home' ? 'Operations' : tab === 'inbox' ? 'Messages' : tab === 'activity' ? 'Queues' : 'Admin profile'}
              </Text>
              <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 2 }]}>
                {roleLabel(role)} dashboard · role locked
              </Text>
            </View>
            {renderDashboardContent()}
          </>
        ) : null}
        {notice ? <InlineAlert message={notice} testID="fresh-notice" tone="info" /> : null}
      </ScrollView>

      {page === 'dashboard' ? (
        <View
          testID="fresh-bottom-nav"
          style={[styles.bottomNav, { borderTopColor: theme.border, backgroundColor: theme.surface }]}
        >
          {([
            ['home', role === 'passenger' ? 'Ride' : role === 'driver' ? 'Shift' : 'Ops', '⌂'],
            ['activity', role === 'driver' ? 'Trips' : role === 'admin' ? 'Queues' : 'Activity', '≡'],
            ['inbox', 'Inbox', '✉'],
            ['profile', 'Profile', '●'],
          ] as const).map(([id, label, icon]) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === id }}
              onPress={() => setTab(id)}
              testID={`fresh-tab-${id}`}
              style={[
                styles.navTab,
                { borderTopColor: tab === id ? theme.primary : 'transparent' },
              ]}
            >
              <Text style={[typography.title, { color: tab === id ? theme.primary : theme.textSecondary }]}>
                {icon}
              </Text>
              <Text style={[typography.caption, { color: tab === id ? theme.primary : theme.textSecondary }]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {expired ? (
        <View style={styles.scrim} testID="fresh-session-expired-sheet">
          <View style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[typography.heading, { color: theme.textPrimary }]}>
              401 Session Expired
            </Text>
            <Text style={[typography.body, { color: theme.textSecondary, marginTop: 6 }]}>
              Re-authenticate to continue as {roleLabel(role)}. Offline outbox items remain saved.
            </Text>
            <View style={[styles.inset, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}>
              <Text style={[typography.label, { color: theme.warning }]}>
                {`${outbox.length} item(s) · Queued — not yet sent items are preserved`}
              </Text>
            </View>
            <ActionButton
              label="Re-authenticate same role"
              onPress={() => {
                setExpired(false);
                beginAuth('sign-in', role ?? undefined);
              }}
              testID="fresh-reauthenticate"
            />
            <ActionButton
              label="Dismiss"
              tone="secondary"
              onPress={() => setExpired(false)}
              testID="fresh-expired-dismiss"
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

interface LocationSelectorProps {
  label: string;
  target: VoiceTarget;
  value: LocationPath;
  expanded: boolean;
  confirmed: boolean;
  coordinates: { latitude: string; longitude: string };
  onChangeCoordinates: (coordinates: { latitude: string; longitude: string }) => void;
  onToggle: () => void;
  onSelect: (
    target: VoiceTarget,
    level: keyof LocationPath,
    value: string,
  ) => void;
  onConfirm: (target: VoiceTarget) => void;
}

function LocationSelector({
  label,
  target,
  value,
  expanded,
  confirmed,
  coordinates,
  onChangeCoordinates,
  onToggle,
  onSelect,
  onConfirm,
}: LocationSelectorProps) {
  const { theme } = useTheme();
  return (
    <View style={[styles.locationCard, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={[typography.caption, { color: theme.textSecondary }]}>{label}</Text>
          <Text style={[typography.label, { color: theme.textPrimary, marginTop: 2 }]}>
            {locationLabel(value)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={onToggle}
          testID={`fresh-${target}-change-location`}
          style={[styles.smallButton, { borderColor: theme.border }]}
        >
          <Text style={[typography.caption, { color: theme.primary }]}>
            {expanded ? 'Done' : 'Change'}
          </Text>
        </Pressable>
      </View>
      {expanded ? (
        <View style={{ marginTop: 8, gap: 8 }}>
          {LOCATION_LEVELS.map((level) => (
            <View key={level}>
              <Text style={[typography.caption, { color: theme.textSecondary, marginBottom: 4 }]}>
                {LOCATION_LEVEL_LABELS[level]}
              </Text>
              <View style={styles.choiceWrap}>
                {locationOptions(level, value).map((option) => (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: value[level] === option }}
                    onPress={() => onSelect(target, level, option)}
                    testID={`fresh-${target}-${level}-${slug(option)}`}
                    style={[
                      styles.choice,
                      {
                        borderColor: value[level] === option ? theme.primary : theme.border,
                        backgroundColor: value[level] === option ? theme.surface : theme.surfaceRaised,
                      },
                    ]}
                  >
                    <Text style={[typography.caption, { color: theme.textPrimary }]}>{option}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.row}>
        <Field
          label="Latitude"
          value={coordinates.latitude}
          onChangeText={(latitude) => onChangeCoordinates({ ...coordinates, latitude })}
          keyboardType="decimal-pad"
          compact
          testID={`fresh-${target}-latitude`}
        />
        <Field
          label="Longitude"
          value={coordinates.longitude}
          onChangeText={(longitude) => onChangeCoordinates({ ...coordinates, longitude })}
          keyboardType="decimal-pad"
          compact
          testID={`fresh-${target}-longitude`}
        />
      </View>
      <ActionButton
        label={confirmed ? `${label} pin confirmed ✓` : `Confirm ${label.toLowerCase()} coordinates`}
        tone={confirmed ? 'secondary' : 'primary'}
        onPress={() => onConfirm(target)}
        testID={`fresh-${target}-confirm-coordinates`}
      />
    </View>
  );
}

interface VoiceNotesProps {
  privacyConsent: boolean;
  onPrivacyConsent: (value: boolean) => void;
  secondsInput: string;
  onSecondsInput: (value: string) => void;
  elapsed: number;
  recording: boolean;
  noteBusy: boolean;
  noteError: string;
  sttErrorStatus: '422' | '429' | '503' | null;
  outbox: OutboxItem[];
  onStart: () => void;
  onFinish: () => void;
  onReceipt: (idempotencyKey: string, receipt: 'Delivered' | 'Read') => void;
  onSttErrorStatus: (status: '422' | '429' | '503' | null) => void;
  onRetryVoiceNote: (idempotencyKey: string) => void;
}

function VoiceNotes({
  privacyConsent,
  onPrivacyConsent,
  secondsInput,
  onSecondsInput,
  elapsed,
  recording,
  noteBusy,
  noteError,
  sttErrorStatus,
  outbox,
  onStart,
  onFinish,
  onReceipt,
  onSttErrorStatus,
  onRetryVoiceNote,
}: VoiceNotesProps) {
  const { theme } = useTheme();
  const notes = outbox.filter((item) => item.kind === 'voice-note');
  return (
    <Surface>
      <Text style={[typography.heading, { color: theme.textPrimary }]}>Voice notes</Text>
      <Text style={[typography.body, { color: theme.textSecondary, marginTop: 6 }]}>
        Add a private 1–300 second voice note. This preview creates only an opaque attachment reference; it does not access the microphone or upload audio.
      </Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: privacyConsent }}
        onPress={() => onPrivacyConsent(!privacyConsent)}
        testID="fresh-voice-privacy"
        style={[styles.consentRow, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}
      >
        <View style={[styles.checkbox, { borderColor: privacyConsent ? theme.primary : theme.border, backgroundColor: privacyConsent ? theme.primary : 'transparent' }]}>
          {privacyConsent ? <Text style={[typography.caption, { color: theme.textInverse }]}>✓</Text> : null}
        </View>
        <Text style={[typography.caption, { color: theme.textPrimary, flex: 1 }]}>
          I consent to the voice-note privacy notice before recording.
        </Text>
      </Pressable>
      <Field
        label="Voice-note duration (seconds)"
        value={secondsInput}
        onChangeText={onSecondsInput}
        keyboardType="number-pad"
        testID="fresh-note-duration"
      />
      <Text style={[typography.caption, { color: theme.textSecondary }]}>
        {`Allowed duration: 1–300 seconds · Captured in preview: ${elapsed}s`}
      </Text>
      {recording ? (
        <ActionButton
          label={`Finish preview recording (${elapsed}s)`}
          onPress={onFinish}
          tone="secondary"
          testID="fresh-note-finish"
        />
      ) : elapsed > 0 ? (
        <ActionButton
          label={`Save preview voice note (${elapsed}s)`}
          onPress={onFinish}
          disabled={noteBusy}
          testID="fresh-note-save"
        />
      ) : (
        <ActionButton
          label={noteBusy ? 'Preparing opaque reference…' : 'Start voice note'}
          onPress={onStart}
          disabled={noteBusy}
          testID="fresh-note-start"
        />
      )}
      {noteError ? <InlineAlert message={noteError} testID="fresh-note-error" /> : null}
      <View style={[styles.inset, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}>
        <Text style={[typography.label, { color: theme.textPrimary }]}>Speech-to-text fallback</Text>
        <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 4 }]}>
          Confidence is measured from 0.00 to 1.00. When confidence is low, re-record or type manually before confirming.
        </Text>
        <Text style={[typography.caption, { color: theme.warning, marginTop: 6 }]}>
          Error states: 422 validation · 429 rate limited · 503 transcription unavailable (preview examples only).
        </Text>
        <View style={styles.row}>
          {(['422', '429', '503'] as const).map((status) => (
            <ActionButton
              key={status}
              label={`Preview ${status}`}
              tone="secondary"
              onPress={() => onSttErrorStatus(status)}
              testID={`fresh-stt-trigger-${status}`}
            />
          ))}
          {sttErrorStatus ? (
            <ActionButton
              label="Clear STT message"
              tone="secondary"
              onPress={() => onSttErrorStatus(null)}
              testID="fresh-stt-clear"
            />
          ) : null}
        </View>
        {sttErrorStatus ? (
          <InlineAlert
            tone="warning"
            message={`${sttErrorStatus} · ${sttErrorStatus === '422' ? 'Check note duration and transcript.' : sttErrorStatus === '429' ? 'Wait before another transcription attempt.' : 'Use Re-record or Type Manually.'}`}
            testID={`fresh-stt-${sttErrorStatus}`}
          />
        ) : null}
      </View>
      <Text style={[typography.title, { color: theme.textPrimary, marginTop: 12 }]}>
        Outbox & receipts
      </Text>
      {notes.length === 0 ? (
        <Text style={[typography.caption, { color: theme.textSecondary }]}>No voice notes queued.</Text>
      ) : (
        notes.map((note) => (
          <View
            key={note.idempotencyKey}
            testID={`fresh-note-${note.idempotencyKey.slice(0, 8)}`}
            style={[styles.inset, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              {`Voice note · ${note.durationSeconds ?? 0}s · ${note.receipt}`}
            </Text>
            <Text style={[typography.caption, typography.mono, { color: theme.textSecondary, marginTop: 4 }]}>
              {`attachment_ref: ${note.attachmentRef}`}
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 4 }]}>
              {`Idempotency-Key: ${note.idempotencyKey.slice(0, 12)}…`}
            </Text>
            {note.receipt === 'Queued — not yet sent' ? (
              <View style={styles.row}>
                <ActionButton
                  label="Retry with same key"
                  tone="secondary"
                  onPress={() => onRetryVoiceNote(note.idempotencyKey)}
                  testID={`fresh-note-retry-${note.idempotencyKey.slice(0, 8)}`}
                />
                <ActionButton
                  label="Demo Delivered receipt"
                  tone="secondary"
                  onPress={() => onReceipt(note.idempotencyKey, 'Delivered')}
                  testID={`fresh-note-delivered-${note.idempotencyKey.slice(0, 8)}`}
                />
                <ActionButton
                  label="Demo Read receipt"
                  tone="secondary"
                  onPress={() => onReceipt(note.idempotencyKey, 'Read')}
                  testID={`fresh-note-read-${note.idempotencyKey.slice(0, 8)}`}
                />
              </View>
            ) : null}
          </View>
        ))
      )}
      <Text style={[typography.caption, { color: theme.textSecondary, marginTop: 4 }]}>
        Delivered / Read are local preview receipt states, not server confirmations.
      </Text>
    </Surface>
  );
}

interface PickupCueCardProps {
  stale: boolean;
  updatedAt: number;
  fallback: VoiceFallback | null;
  onRefresh: () => void;
  onFallback: (fallback: VoiceFallback) => void;
}

function PickupCueCard({
  stale,
  updatedAt,
  fallback,
  onRefresh,
  onFallback,
}: PickupCueCardProps) {
  const { theme } = useTheme();
  const smsSummary = 'KONA PREVIEW · Pickup cue: Kakuma 3, Zone 2 · ETA 6 min';
  const base45Summary = base45Encode(utf8Encode(smsSummary));
  return (
    <Surface>
      <Text style={[typography.title, { color: theme.textPrimary }]}>Pickup ETA cue</Text>
      <Readout
        label="Preview ETA"
        value={stale ? 'Stale · refresh required' : '6 minutes · sample cue'}
      />
      <Text style={[typography.caption, { color: theme.textSecondary }]}>
        {`Updated ${new Date(updatedAt).toLocaleTimeString()} · sample data only; no driver telemetry.`}
      </Text>
      <ActionButton
        label="Refresh pickup cue"
        tone="secondary"
        onPress={onRefresh}
        testID="fresh-refresh-cue"
      />
      <View style={styles.row}>
        <ActionButton label="SMS" tone="secondary" onPress={() => onFallback('sms')} testID="fresh-fallback-sms" />
        <ActionButton label="USSD *384*88#" tone="secondary" onPress={() => onFallback('ussd')} testID="fresh-fallback-ussd" />
        <ActionButton label="Base45" tone="secondary" onPress={() => onFallback('base45')} testID="fresh-fallback-base45" />
      </View>
      {fallback ? (
        <View style={[styles.inset, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}>
          <Text style={[typography.label, { color: theme.textPrimary }]}>
            {`${fallback.toUpperCase()} fallback · preview`}
          </Text>
          <Text selectable style={[typography.caption, typography.mono, { color: theme.textSecondary, marginTop: 4 }]}>
            {fallback === 'sms'
              ? smsSummary
              : fallback === 'ussd'
                ? '*384*88# · dial manually when ready'
                : base45Summary}
          </Text>
        </View>
      ) : null}
    </Surface>
  );
}

function Surface({ children }: React.PropsWithChildren) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.surface,
        {
          backgroundColor: theme.surface,
          borderColor: theme.preferences.highContrast ? theme.borderStrong : theme.border,
          borderWidth: theme.preferences.highContrast ? 2 : 1,
        },
      ]}
    >
      {children}
    </View>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  testID: string;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad';
  compact?: boolean;
}

function Field({
  label,
  value,
  onChangeText,
  testID,
  placeholder,
  secureTextEntry = false,
  keyboardType = 'default',
  compact = false,
}: FieldProps) {
  const { theme } = useTheme();
  return (
    <View style={{ flex: compact ? 1 : undefined, marginTop: compact ? 0 : 10 }}>
      <Text style={[typography.caption, { color: theme.textSecondary, marginBottom: 4 }]}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? label}
        placeholderTextColor={theme.textSecondary}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        testID={testID}
        style={[
          styles.input,
          {
            minHeight: 48,
            backgroundColor: theme.surfaceRaised,
            borderColor: theme.preferences.highContrast ? theme.borderStrong : theme.border,
            borderWidth: theme.preferences.highContrast ? 2 : 1,
            color: theme.textPrimary,
          },
        ]}
      />
    </View>
  );
}

interface ChoiceGroupProps<T extends string> {
  values: readonly T[];
  selected: T;
  onSelect: (value: T) => void;
  testID: string;
}

function ChoiceGroup<T extends string>({
  values,
  selected,
  onSelect,
  testID,
}: ChoiceGroupProps<T>) {
  const { theme } = useTheme();
  return (
    <View style={styles.choiceWrap}>
      {values.map((value) => (
        <Pressable
          key={value}
          accessibilityRole="button"
          accessibilityState={{ selected: value === selected }}
          onPress={() => onSelect(value)}
          testID={`${testID}-${slug(value)}`}
          style={[
            styles.choice,
            {
              minHeight: touchTargets.minimum,
              borderColor: value === selected ? theme.primary : theme.border,
              borderWidth: theme.preferences.highContrast ? 2 : 1,
              backgroundColor: value === selected ? theme.surfaceRaised : theme.surface,
            },
          ]}
        >
          <Text style={[typography.caption, { color: value === selected ? theme.primary : theme.textPrimary }]}>
            {value}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

interface ActionButtonProps {
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'secondary';
  disabled?: boolean;
  testID: string;
}

function ActionButton({
  label,
  onPress,
  tone = 'primary',
  disabled = false,
  testID,
}: ActionButtonProps) {
  const { theme } = useTheme();
  const primary = tone === 'primary';
  const buttonStyle: ViewStyle = {
    minWidth: touchTargets.minimum,
    minHeight: primary ? 52 : 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.x3,
    borderRadius: radii.md,
    borderWidth: theme.preferences.highContrast ? 2 : 1,
    borderColor: primary ? theme.primary : theme.border,
    backgroundColor: primary ? theme.primary : theme.surfaceRaised,
    opacity: disabled ? 0.52 : 1,
    marginTop: 10,
  };
  const labelStyle: TextStyle = {
    ...typography.label,
    color: primary ? theme.textInverse : theme.textPrimary,
    textAlign: 'center',
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={buttonStyle}
    >
      <Text style={labelStyle}>{label}</Text>
    </Pressable>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <View style={[styles.readout, { borderColor: theme.border, backgroundColor: theme.surfaceRaised }]}>
      <Text style={[typography.caption, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[typography.label, { color: theme.textPrimary, marginTop: 2 }]}>{value}</Text>
    </View>
  );
}

function InlineAlert({
  message,
  tone = 'danger',
  testID,
}: {
  message: string;
  tone?: 'danger' | 'warning' | 'info';
  testID: string;
}) {
  const { theme } = useTheme();
  const color =
    tone === 'danger' ? theme.danger : tone === 'warning' ? theme.warning : theme.info;
  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      style={[styles.alert, { borderColor: color, backgroundColor: theme.surfaceRaised }]}
    >
      <Text style={[typography.caption, { color }]}>{message}</Text>
    </View>
  );
}

function parseNoteDuration(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 300) return 300;
  return parsed;
}

function roleLabel(role: ApprovedRole | null): string {
  if (role === 'driver') return 'Driver';
  if (role === 'admin') return 'Admin';
  return 'Passenger';
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function locationLabel(path: LocationPath): string {
  return `${path.community}, ${path.site}, ${path.zone}, ${path.block}`;
}

function locationOptions(
  level: keyof LocationPath,
  current: LocationPath,
): string[] {
  if (level === 'county') return ['Turkana County', 'Nairobi County'];
  if (level === 'community') {
    return current.county === 'Turkana County'
      ? ['Kakuma Refugee Camp', 'Kakuma Town']
      : ['Kibera Community', 'Westlands'];
  }
  if (level === 'site') {
    return current.community === 'Kakuma Refugee Camp'
      ? ['Kakuma 1', 'Kakuma 3']
      : ['Sector 1', 'Sector 2'];
  }
  if (level === 'zone') return ['Zone 1', 'Zone 2', 'Zone 3'];
  return ['Block A', 'Block B', 'Block C'];
}

function resetLocationPath(
  current: LocationPath,
  level: keyof LocationPath,
  value: string,
): LocationPath {
  const index = LOCATION_LEVELS.indexOf(level);
  const next = { ...current, [level]: value };
  for (const downstream of LOCATION_LEVELS.slice(index + 1)) {
    const options = locationOptions(downstream, next);
    next[downstream] = options[0];
  }
  return next;
}

interface RecognitionAlternative {
  transcript: string;
  confidence?: number;
}

interface RecognitionResult extends ArrayLike<RecognitionAlternative> {}

interface RecognitionEvent {
  results: ArrayLike<RecognitionResult>;
}

interface RecognitionErrorEvent {
  error: string;
}

interface BrowserRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface BrowserRecognitionWindow extends Window {
  SpeechRecognition?: new () => BrowserRecognition;
  webkitSpeechRecognition?: new () => BrowserRecognition;
}

function getBrowserRecognition():
  | (new () => BrowserRecognition)
  | undefined {
  if (typeof window === 'undefined') return undefined;
  const browser = window as BrowserRecognitionWindow;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

const styles = {
  topBar: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.x2,
    paddingHorizontal: spacing.x3,
    borderBottomWidth: 1,
  } satisfies ViewStyle,
  backButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.md,
  } satisfies ViewStyle,
  statusButton: {
    minWidth: 72,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.x2,
  } satisfies ViewStyle,
  previewNotice: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.x3,
    borderBottomWidth: 1,
  } satisfies ViewStyle,
  surface: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.x4,
    gap: spacing.x2,
  } satisfies ViewStyle,
  heroMark: {
    width: 56,
    height: 56,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
  } satisfies ViewStyle,
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.x2,
  } satisfies ViewStyle,
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.x2,
  } satisfies ViewStyle,
  choiceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.x1,
    marginTop: spacing.x1,
  } satisfies ViewStyle,
  choice: {
    minHeight: touchTargets.minimum,
    minWidth: touchTargets.minimum,
    justifyContent: 'center',
    paddingHorizontal: spacing.x2,
    borderWidth: 1,
    borderRadius: radii.md,
  } satisfies ViewStyle,
  input: {
    minHeight: 48,
    width: '100%',
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.x3,
    fontSize: 16,
  } satisfies TextStyle,
  locationCard: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.x3,
    marginTop: spacing.x2,
  } satisfies ViewStyle,
  smallButton: {
    minHeight: 44,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.x2,
  } satisfies ViewStyle,
  inset: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.x3,
    marginTop: spacing.x2,
  } satisfies ViewStyle,
  readout: {
    minHeight: 56,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.x3,
    marginTop: spacing.x2,
  } satisfies ViewStyle,
  alert: {
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.x3,
    paddingVertical: spacing.x2,
    marginTop: spacing.x2,
  } satisfies ViewStyle,
  consentRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.x2,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.x2,
    marginTop: spacing.x3,
  } satisfies ViewStyle,
  checkbox: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.sm,
  } satisfies ViewStyle,
  dashboardHeading: {
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.x4,
  } satisfies ViewStyle,
  bottomNav: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingBottom: spacing.x2,
  } satisfies ViewStyle,
  navTab: {
    flex: 1,
    minHeight: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 2,
    gap: 2,
  } satisfies ViewStyle,
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.56)',
  } satisfies ViewStyle,
  sheet: {
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.x4,
    paddingBottom: spacing.x8,
  } satisfies ViewStyle,
};
