import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { getKonaRuntime, type KonaRuntime } from "./KonaRuntime";

/* ============================================================================
 * 1. TYPES, RBAC PERMISSIONS & OFFLINE ROLE CACHE DEFINITIONS
 * ============================================================================ */

type KonaRole = "guest" | "passenger" | "driver" | "admin";
type ThemeMode = "light" | "dark" | "high-contrast";
type LocaleCode = "en-KE" | "sw-KE" | "so-SO" | "ar" | "fr";
type IdDocumentType =
  | "National ID"
  | "Refugee ID / Manifest No."
  | "Passport";
type VehicleTier =
  | "Boda-Boda"
  | "Small Car-Taxi"
  | "Minibus/Bus"
  | "Cargo-Lorry";
type TerrainType = "Paved" | "Gravel" | "Mud track";
type OrderMode = "Normal" | "Emergency";
type VoiceNoteSyncState =
  | "pending"
  | "uploading"
  | "queued"
  | "synced"
  | "failed";
type OutboxItemStatus =
  | "Queued — not yet sent"
  | "Syncing"
  | "Synced"
  | "Failed — tap retry";
type ProtocolErrorCode = "422" | "429" | "503";

interface ProtocolErrorState {
  code: ProtocolErrorCode;
  title: string;
  detail: string;
  retryAfterSec?: number;
}

type Permission =
  | "ride:quote"
  | "ride:book"
  | "payment:mpesa"
  | "driver:dispatch"
  | "driver:trip_execute"
  | "admin:ops_map"
  | "admin:override_order"
  | "admin:approve_driver"
  | "voice:assist";

interface CachedSessionEnvelope {
  userId: string;
  fullName: string;
  phone: string;
  email?: string;
  role: KonaRole;
  permissions: readonly Permission[];
  driverApprovalStatus?: "pending_kyc" | "approved" | "suspended";
  vehicleTier?: VehicleTier;
  terrainReadiness?: readonly TerrainType[];
  idType?: IdDocumentType;
  idNumber?: string;
  address?: string;
  preferredLandmark?: string;
  emergencyContact?: string;
  paymentPreference?: "M-Pesa" | "Cash";
  plateNumber?: string;
  chassisNumber?: string;
  licenceNumber?: string;
  cachedAt: string;
  outboxCount: number;
}

interface VerifiedLocation {
  label: string;
  hierarchy: readonly string[];
  latitude: number;
  longitude: number;
}

interface VoiceNoteItem {
  id: string;
  idempotencyKey: string;
  senderRole: "passenger" | "driver";
  durationSeconds: number;
  attachmentRef: string;
  syncState: VoiceNoteSyncState;
  deliveryReceipt: "Delivered" | "Read" | "Local Draft";
  transcript: string;
  confidence: number;
  locale: LocaleCode;
  manualOverride?: boolean;
}

interface OutboxQueueItem {
  id: string;
  type: "RIDE_ORDER" | "TRIP_STAGE" | "VOICE_NOTE";
  summary: string;
  status: OutboxItemStatus;
  createdAt: string;
  idempotencyKey: string;
  attempts: number;
}

interface TripHistoryRecord {
  id: string;
  routeLabel: string;
  tier: VehicleTier;
  terrain: TerrainType;
  fareKes: number;
  status: "Completed" | "Queued Sync" | "Cancelled";
  paymentMethod: "M-Pesa" | "Cash";
  timestamp: string;
}

interface IncomingOrderCandidate {
  orderId: string;
  tier: VehicleTier;
  terrain: TerrainType;
  mode: OrderMode;
  fareKes: number;
  pickupLabel: string;
  destinationLabel: string;
  distanceKm: number;
  etaMin: number;
}

interface AdminDriverRecord {
  driverId: string;
  name: string;
  tier: VehicleTier;
  plate: string;
  licence: string;
  status: "pending_kyc" | "approved" | "suspended";
}

interface AdminZoneRule {
  zoneId: string;
  name: string;
  baseFareKes: number;
  terrainMultiplier: string;
  emergencySurchargeKes: number;
  active: boolean;
}

interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  targetId: string;
  timestamp: string;
}

const ROLE_PERMISSIONS: Record<KonaRole, readonly Permission[]> = {
  guest: ["ride:quote", "voice:assist"],
  passenger: ["ride:quote", "ride:book", "payment:mpesa", "voice:assist"],
  driver: ["driver:dispatch", "driver:trip_execute", "voice:assist"],
  admin: [
    "admin:ops_map",
    "admin:override_order",
    "admin:approve_driver",
    "voice:assist",
  ],
};

function can(
  session: CachedSessionEnvelope | null,
  permission: Permission
): boolean {
  if (!session) return false;
  return session.permissions.includes(permission);
}

const PROTOCOL_ERROR_PRESETS: Record<ProtocolErrorCode, ProtocolErrorState> = {
  "422": {
    code: "422",
    title: "422 · Route or Tier Unavailable",
    detail:
      "Selected vehicle tier cannot traverse current terrain corridor or quote window expired. Adjust tier/terrain or refresh quote.",
  },
  "429": {
    code: "429",
    title: "429 · Rate Limit / Backoff Active",
    detail:
      "Too many dispatch/STT/translation requests in quick succession. Exponential backoff is guarding the client queue.",
    retryAfterSec: 12,
  },
  "503": {
    code: "503",
    title: "503 · Provider Fallback Mode",
    detail:
      "Upstream speech/translation/dispatch provider degraded. KONA switched to cached locale bundle, manual confirmation, and USSD *384*88#.",
  },
};

const DRIVER_DISPATCH_QUEUE: readonly IncomingOrderCandidate[] = [
  {
    orderId: "ORD-KNA-88412",
    tier: "Boda-Boda",
    terrain: "Gravel",
    mode: "Normal",
    fareKes: 150,
    pickupLabel: "Kakuma 3, Zone 2, Block 5",
    destinationLabel: "Kakuma Town Market",
    distanceKm: 4.2,
    etaMin: 11,
  },
  {
    orderId: "ORD-KNA-88419",
    tier: "Small Car-Taxi",
    terrain: "Mud track",
    mode: "Emergency",
    fareKes: 465,
    pickupLabel: "Kakuma 1 Clinic Gate",
    destinationLabel: "Kakuma Mission Hospital",
    distanceKm: 6.8,
    etaMin: 16,
  },
  {
    orderId: "ORD-KNA-88425",
    tier: "Cargo-Lorry",
    terrain: "Gravel",
    mode: "Normal",
    fareKes: 1180,
    pickupLabel: "Kalobeyei Settlement Stage",
    destinationLabel: "Kakuma Logistics Hub",
    distanceKm: 14.5,
    etaMin: 28,
  },
];

/* ============================================================================
 * 2. LOCATION TREE PRESETS, BASE45 HELPER & THEME TOKEN ENGINE
 * ============================================================================ */

const DEFAULT_LOCATIONS: Record<"pickup" | "destination", VerifiedLocation> = {
  pickup: {
    label: "Kakuma 3, Zone 2, Block 5",
    hierarchy: [
      "Kakuma",
      "Kakuma Refugee Camp",
      "Kakuma 3",
      "Zone 2",
      "Block 5",
    ],
    latitude: 3.7124,
    longitude: 34.8562,
  },
  destination: {
    label: "Kakuma Town Market",
    hierarchy: ["Kakuma", "Kakuma Town", "Central Market Stage"],
    latitude: 3.7318,
    longitude: 34.8694,
  },
};

const LANDMARK_PRESETS: readonly VerifiedLocation[] = [
  {
    label: "Kakuma 3, Zone 2, Block 5",
    hierarchy: [
      "Kakuma",
      "Kakuma Refugee Camp",
      "Kakuma 3",
      "Zone 2",
      "Block 5",
    ],
    latitude: 3.7124,
    longitude: 34.8562,
  },
  {
    label: "Kakuma Town Market",
    hierarchy: ["Kakuma", "Kakuma Town", "Central Market Stage"],
    latitude: 3.7318,
    longitude: 34.8694,
  },
  {
    label: "KNH Hospital Gate",
    hierarchy: ["Nairobi", "Upper Hill", "Kenyatta National Hospital", "Gate A"],
    latitude: -1.3013,
    longitude: 36.8071,
  },
  {
    label: "Gikomba Market Stage",
    hierarchy: ["Nairobi", "Pumwani", "Gikomba", "Main Bus Stage"],
    latitude: -1.2841,
    longitude: 36.8355,
  },
];

const BASE45_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

function encodeCompactBase45(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 2) {
    const a = input.charCodeAt(i);
    if (i + 1 < input.length) {
      const b = input.charCodeAt(i + 1);
      const x = (a << 8) + b;
      const e = Math.floor(x / (45 * 45));
      const rem = x % (45 * 45);
      const d = Math.floor(rem / 45);
      const c = rem % 45;
      out += BASE45_ALPHABET[c] + BASE45_ALPHABET[d] + BASE45_ALPHABET[e];
    } else {
      const d = Math.floor(a / 45);
      const c = a % 45;
      out += BASE45_ALPHABET[c] + BASE45_ALPHABET[d];
    }
  }
  return out;
}

interface ThemeTokens {
  bgScreen: string;
  bgSurface: string;
  bgInput: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderHairline: string;
  borderInput: string;
  borderWidth: number;
  crimson: string;
  crimsonText: string;
  cyan: string;
  cyanSoft: string;
  error: string;
  errorSoft: string;
  warning: string;
  warningSoft: string;
  success: string;
  mapCanvas: string;
  mapRoad: string;
  mapBlock: string;
}

function getThemeTokens(mode: ThemeMode): ThemeTokens {
  if (mode === "high-contrast") {
    return {
      bgScreen: "#000000",
      bgSurface: "#000000",
      bgInput: "#000000",
      textPrimary: "#FFFFFF",
      textSecondary: "#FFFFFF",
      textMuted: "#E5E5E5",
      borderHairline: "#FFFFFF",
      borderInput: "#FFFFFF",
      borderWidth: 2,
      crimson: "#BE123C",
      crimsonText: "#FFFFFF",
      cyan: "#22D3EE",
      cyanSoft: "#083344",
      error: "#EF4444",
      errorSoft: "#3B070C",
      warning: "#F59E0B",
      warningSoft: "#3B1F06",
      success: "#10B981",
      mapCanvas: "#000000",
      mapRoad: "#FFFFFF",
      mapBlock: "#111111",
    };
  }
  if (mode === "dark") {
    return {
      bgScreen: "#0A0A0C",
      bgSurface: "#141418",
      bgInput: "#18181E",
      textPrimary: "#FFFFFF",
      textSecondary: "#A1A1AA",
      textMuted: "#71717A",
      borderHairline: "#27272A",
      borderInput: "#32323B",
      borderWidth: 1,
      crimson: "#BE123C",
      crimsonText: "#FFFFFF",
      cyan: "#22D3EE",
      cyanSoft: "#083344",
      error: "#EF4444",
      errorSoft: "#2A0E12",
      warning: "#F59E0B",
      warningSoft: "#291D08",
      success: "#10B981",
      mapCanvas: "#111318",
      mapRoad: "#1F242E",
      mapBlock: "#161921",
    };
  }
  return {
    bgScreen: "#FFFFFF",
    bgSurface: "#F6F6F6",
    bgInput: "#F6F6F6",
    textPrimary: "#000000",
    textSecondary: "#545454",
    textMuted: "#757575",
    borderHairline: "#E2E2E2",
    borderInput: "#D4D4D4",
    borderWidth: 1,
    crimson: "#BE123C",
    crimsonText: "#FFFFFF",
    cyan: "#0891B2",
    cyanSoft: "#ECFEFF",
    error: "#EF4444",
    errorSoft: "#FEF2F2",
    warning: "#D97706",
    warningSoft: "#FFFBEB",
    success: "#059669",
    mapCanvas: "#E8ECEF",
    mapRoad: "#FFFFFF",
    mapBlock: "#DCE2E7",
  };
}

/* ============================================================================
 * 3. REUSABLE REACT NATIVE CONTAINER, HEADER & BOTTOM NAVIGATION PRIMITIVES
 * ============================================================================ */

interface TopBackHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightBadge?: string;
  onRightBadgePress?: () => void;
  tokens: ThemeTokens;
}

function TopBackHeader({
  title,
  subtitle,
  onBack,
  rightBadge,
  onRightBadgePress,
  tokens,
}: TopBackHeaderProps) {
  return (
    <View
      style={[
        styles.topHeader,
        {
          backgroundColor: tokens.bgScreen,
          borderBottomColor: tokens.borderHairline,
          borderBottomWidth: tokens.borderWidth,
        },
      ]}
    >
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack}
          style={[
            styles.backButton,
            {
              backgroundColor: tokens.bgSurface,
              borderColor: tokens.borderHairline,
              borderWidth: tokens.borderWidth,
            },
          ]}
        >
          <Text style={[styles.backButtonText, { color: tokens.textPrimary }]}>
            ←
          </Text>
        </Pressable>
      ) : (
        <View
          style={[
            styles.brandSquare,
            { backgroundColor: tokens.crimson },
          ]}
        >
          <Text style={[styles.brandSquareText, { color: tokens.crimsonText }]}>
            K
          </Text>
        </View>
      )}

      <View style={styles.headerTitleBlock}>
        <Text
          numberOfLines={1}
          style={[styles.headerTitle, { color: tokens.textPrimary }]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={1}
            style={[styles.headerSubtitle, { color: tokens.textSecondary }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {rightBadge ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRightBadgePress}
          disabled={!onRightBadgePress}
          style={[
            styles.rightBadgeButton,
            {
              backgroundColor:
                rightBadge === "SOS" ? tokens.errorSoft : tokens.bgSurface,
              borderColor:
                rightBadge === "SOS" ? tokens.error : tokens.borderHairline,
              borderWidth: tokens.borderWidth,
            },
          ]}
        >
          <Text
            style={[
              styles.rightBadgeText,
              {
                color:
                  rightBadge === "SOS" ? tokens.error : tokens.textPrimary,
              },
            ]}
          >
            {rightBadge}
          </Text>
        </Pressable>
      ) : (
        <View style={styles.headerSpacer} />
      )}
    </View>
  );
}

interface SectionContainerProps {
  title?: string;
  badge?: string;
  errorText?: string;
  warningText?: string;
  protocolError?: ProtocolErrorState | null;
  onDismissProtocolError?: () => void;
  tokens: ThemeTokens;
  children: React.ReactNode;
}

function SectionContainer({
  title,
  badge,
  errorText,
  warningText,
  protocolError,
  onDismissProtocolError,
  tokens,
  children,
}: SectionContainerProps) {
  const hasAlert = Boolean(errorText || protocolError);
  const borderColor = hasAlert
    ? tokens.error
    : warningText
      ? tokens.warning
      : tokens.borderHairline;
  const borderWidth = hasAlert || warningText ? 2 : tokens.borderWidth;

  return (
    <View
      style={[
        styles.sectionContainer,
        {
          backgroundColor: tokens.bgSurface,
          borderColor,
          borderWidth,
        },
      ]}
    >
      {title || badge ? (
        <View style={styles.sectionHeaderRow}>
          {title ? (
            <Text
              style={[styles.sectionTitle, { color: tokens.textPrimary }]}
            >
              {title}
            </Text>
          ) : (
            <View />
          )}
          {badge ? (
            <View
              style={[
                styles.sectionBadge,
                {
                  backgroundColor: tokens.cyanSoft,
                  borderColor: tokens.cyan,
                },
              ]}
            >
              <Text
                style={[styles.sectionBadgeText, { color: tokens.textPrimary }]}
              >
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {children}

      {protocolError ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.protocolAlertBox,
            {
              backgroundColor: tokens.errorSoft,
              borderColor: tokens.error,
            },
          ]}
        >
          <View style={styles.protocolAlertTopRow}>
            <Text style={[styles.protocolAlertTitle, { color: tokens.error }]}>
              {protocolError.title}
            </Text>
            {onDismissProtocolError ? (
              <Pressable
                accessibilityRole="button"
                onPress={onDismissProtocolError}
                style={[
                  styles.dismissBtn,
                  {
                    borderColor: tokens.error,
                    backgroundColor: tokens.bgScreen,
                  },
                ]}
              >
                <Text style={[styles.dismissBtnText, { color: tokens.error }]}>
                  DISMISS
                </Text>
              </Pressable>
            ) : null}
          </View>
          <Text
            style={[styles.protocolAlertDetail, { color: tokens.textPrimary }]}
          >
            {protocolError.detail}
          </Text>
          {protocolError.retryAfterSec ? (
            <Text style={[styles.monoText, { color: tokens.error }]}>
              Retry-After: {protocolError.retryAfterSec}s
            </Text>
          ) : null}
        </View>
      ) : null}

      {errorText ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.inlineErrorBox,
            {
              backgroundColor: tokens.errorSoft,
              borderColor: tokens.error,
            },
          ]}
        >
          <Text style={[styles.inlineErrorText, { color: tokens.error }]}>
            ! {errorText}
          </Text>
        </View>
      ) : null}

      {warningText ? (
        <View
          style={[
            styles.inlineWarningBox,
            {
              backgroundColor: tokens.warningSoft,
              borderColor: tokens.warning,
            },
          ]}
        >
          <Text
            style={[styles.inlineWarningText, { color: tokens.textPrimary }]}
          >
            {warningText}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

interface BottomTabItem<T extends string> {
  key: T;
  label: string;
  glyph: string;
}

interface BottomTabBarProps<T extends string> {
  items: readonly BottomTabItem<T>[];
  activeKey: T;
  onSelect: (key: T) => void;
  tokens: ThemeTokens;
}

function BottomTabBar<T extends string>({
  items,
  activeKey,
  onSelect,
  tokens,
}: BottomTabBarProps<T>) {
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bottomTabBar,
        {
          backgroundColor: tokens.bgScreen,
          borderTopColor: tokens.borderHairline,
          borderTopWidth: tokens.borderWidth,
        },
      ]}
    >
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(item.key)}
            style={styles.bottomTabButton}
          >
            <Text
              style={[
                styles.bottomTabGlyph,
                { color: active ? tokens.crimson : tokens.textMuted },
              ]}
            >
              {item.glyph}
            </Text>
            <Text
              style={[
                styles.bottomTabLabel,
                {
                  color: active ? tokens.textPrimary : tokens.textMuted,
                  fontWeight: active ? "700" : "500",
                },
              ]}
            >
              {item.label}
            </Text>
            {active ? (
              <View
                style={[
                  styles.bottomTabIndicator,
                  { backgroundColor: tokens.crimson },
                ]}
              />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/* ============================================================================
 * 4. HUMAN-IN-THE-LOOP VOICE ASSIST WIDGETS (CAPTURE -> VERIFY -> CONFIRM -> SPEAK)
 * ============================================================================ */

interface VoiceLocationCaptureCardProps {
  fieldLabel: "Pickup Location" | "Destination";
  fieldKey: "pickup" | "destination";
  locale: LocaleCode;
  isOffline: boolean;
  value: VerifiedLocation;
  onConfirmLocation: (loc: VerifiedLocation) => void;
  tokens: ThemeTokens;
}

function VoiceLocationCaptureCard({
  fieldLabel,
  fieldKey,
  locale,
  isOffline,
  value,
  onConfirmLocation,
  tokens,
}: VoiceLocationCaptureCardProps) {
  const [listening, setListening] = useState(false);
  const [draftTranscript, setDraftTranscript] = useState<string | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<string>("Block 5");
  const [fallbackNotice, setFallbackNotice] = useState<string | undefined>(
    undefined
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleMicTrigger = () => {
    setFallbackNotice(undefined);
    if (isOffline) {
      setListening(false);
      setDraftTranscript(
        fieldKey === "pickup"
          ? 'Partial draft: "Kakuma three zone..." (Offline)'
          : 'Partial draft: "Kakuma town..." (Offline)'
      );
      setFallbackNotice(
        "Connectivity dropped: mic paused, local draft saved. Choose preset/block below or dial USSD *384*88#."
      );
      return;
    }
    setListening(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setListening(false);
      setDraftTranscript(
        fieldKey === "pickup"
          ? "Kakuma three zone two"
          : "Kakuma town market stage"
      );
    }, 220);
  };

  const handleConfirmDraft = () => {
    if (fieldKey === "pickup") {
      onConfirmLocation({
        label: `Kakuma 3, Zone 2, ${selectedBlock}`,
        hierarchy: [
          "Kakuma",
          "Kakuma Refugee Camp",
          "Kakuma 3",
          "Zone 2",
          selectedBlock,
        ],
        latitude: 3.7124,
        longitude: 34.8562,
      });
    } else {
      onConfirmLocation(DEFAULT_LOCATIONS.destination);
    }
    setDraftTranscript(null);
    setFallbackNotice(undefined);
  };

  return (
    <SectionContainer
      title={fieldLabel}
      badge={`Voice · ${locale}`}
      warningText={fallbackNotice}
      tokens={tokens}
    >
      <View style={styles.rowBetweenCenter}>
        <View style={styles.flex1MinZero}>
          <Text style={[styles.locLabel, { color: tokens.textPrimary }]}>
            {value.label}
          </Text>
          <Text style={[styles.locCoords, { color: tokens.textSecondary }]}>
            {value.hierarchy.join(" -> ")} · ({value.latitude.toFixed(4)},{" "}
            {value.longitude.toFixed(4)})
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Start ${fieldLabel} voice session`}
          onPress={handleMicTrigger}
          style={[
            styles.micCircleBtn,
            {
              backgroundColor: listening ? tokens.crimson : tokens.bgScreen,
              borderColor: listening ? tokens.crimson : tokens.cyan,
            },
          ]}
        >
          <Text
            style={[
              styles.micCircleText,
              { color: listening ? "#FFFFFF" : tokens.textPrimary },
            ]}
          >
            {listening ? "REC" : "MIC"}
          </Text>
        </Pressable>
      </View>

      <View style={styles.wrapRow}>
        {LANDMARK_PRESETS.slice(0, 2).map((preset) => {
          const isSelected = preset.label === value.label;
          return (
            <Pressable
              key={preset.label}
              accessibilityRole="button"
              onPress={() => onConfirmLocation(preset)}
              style={[
                styles.chipButton,
                {
                  borderColor: isSelected ? tokens.cyan : tokens.borderInput,
                  borderWidth: tokens.borderWidth,
                  backgroundColor: isSelected
                    ? tokens.cyanSoft
                    : tokens.bgScreen,
                },
              ]}
            >
              <Text
                style={[styles.chipButtonText, { color: tokens.textPrimary }]}
              >
                {preset.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {draftTranscript ? (
        <View
          style={[
            styles.verifyGateBox,
            {
              backgroundColor: tokens.bgScreen,
              borderColor: tokens.cyan,
            },
          ]}
        >
          <Text
            style={[styles.verifyGateEyebrow, { color: tokens.textSecondary }]}
          >
            VERIFY TRANSCRIPT BEFORE BOOKING
          </Text>
          <Text
            style={[styles.verifyGateQuote, { color: tokens.textPrimary }]}
          >
            "{draftTranscript}"
          </Text>
          {fieldKey === "pickup" ? (
            <View style={styles.wrapRow}>
              {["Block 2", "Block 5", "Block 9"].map((blk) => (
                <Pressable
                  key={blk}
                  accessibilityRole="button"
                  onPress={() => setSelectedBlock(blk)}
                  style={[
                    styles.blockChip,
                    {
                      borderColor:
                        selectedBlock === blk
                          ? tokens.cyan
                          : tokens.borderInput,
                      backgroundColor:
                        selectedBlock === blk
                          ? tokens.cyanSoft
                          : tokens.bgInput,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.blockChipText,
                      { color: tokens.textPrimary },
                    ]}
                  >
                    {blk}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.rowGap8}>
            <Pressable
              accessibilityRole="button"
              onPress={handleConfirmDraft}
              style={[
                styles.primaryActionBtn,
                styles.flex1,
                { backgroundColor: tokens.crimson },
              ]}
            >
              <Text
                style={[
                  styles.primaryActionBtnText,
                  { color: tokens.crimsonText },
                ]}
              >
                Confirm Location
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDraftTranscript(null)}
              style={[
                styles.secondaryActionBtn,
                {
                  borderColor: tokens.borderInput,
                  borderWidth: tokens.borderWidth,
                  backgroundColor: tokens.bgInput,
                },
              ]}
            >
              <Text
                style={[
                  styles.secondaryActionBtnText,
                  { color: tokens.textPrimary },
                ]}
              >
                Retake
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </SectionContainer>
  );
}

interface TtsReadoutCardProps {
  locale: LocaleCode;
  summaryText: string;
  isOffline: boolean;
  cueVersion: number;
  tripStageLabel: string;
  pickupLandmark: string;
  onRefreshCue: () => void;
  tokens: ThemeTokens;
}

function TtsReadoutCard({
  locale,
  summaryText,
  isOffline,
  cueVersion,
  tripStageLabel,
  pickupLandmark,
  onRefreshCue,
  tokens,
}: TtsReadoutCardProps) {
  const [speaking, setSpeaking] = useState(false);

  const compactSmsCue = `KONA:${tripStageLabel.toUpperCase()}|LM:${pickupLandmark}|v${cueVersion}`;
  const compactUssdCue = `*384*88*1*${cueVersion}#`;
  const compactBase45Cue = `K1B45:${encodeCompactBase45(
    `v${cueVersion}:${pickupLandmark}`
  ).slice(0, 18)}`;

  return (
    <SectionContainer
      title="Translated Route, Fare & Live Cue TTS"
      badge={isOffline ? "cached · offline" : `i18n · ${locale}`}
      tokens={tokens}
    >
      <Text style={[styles.ttsSummaryText, { color: tokens.textPrimary }]}>
        {summaryText}
      </Text>

      <View
        style={[
          styles.compactCueBox,
          {
            backgroundColor: tokens.bgScreen,
            borderColor: tokens.borderHairline,
            borderWidth: tokens.borderWidth,
          },
        ]}
      >
        <Text style={[styles.monoText, { color: tokens.textSecondary }]}>
          SMS: {compactSmsCue}
        </Text>
        <Text style={[styles.monoText, { color: tokens.textSecondary }]}>
          USSD: {compactUssdCue}
        </Text>
        <Text style={[styles.monoText, { color: tokens.textSecondary }]}>
          BASE45: {compactBase45Cue}
        </Text>
      </View>

      <View style={styles.rowBetweenWrap}>
        <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
          Stage: {tripStageLabel} · Cue #{cueVersion} (stale cues dropped)
        </Text>
        <View style={styles.rowGap6}>
          <Pressable
            accessibilityRole="button"
            onPress={onRefreshCue}
            style={[
              styles.smallOutlineBtn,
              {
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
                backgroundColor: tokens.bgScreen,
              },
            ]}
          >
            <Text
              style={[
                styles.smallOutlineBtnText,
                { color: tokens.textPrimary },
              ]}
            >
              Poll ETA
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSpeaking((prev) => !prev)}
            style={[
              styles.smallSolidBtn,
              {
                backgroundColor: speaking ? tokens.error : tokens.crimson,
              },
            ]}
          >
            <Text style={styles.smallSolidBtnText}>
              {speaking ? "Mute / Pause" : "Speak Audio"}
            </Text>
          </Pressable>
        </View>
      </View>
    </SectionContainer>
  );
}

interface VoiceNoteCardProps {
  senderRole: "passenger" | "driver";
  locale: LocaleCode;
  isOffline: boolean;
  onQueueOutbox: (item: OutboxQueueItem) => void;
  tokens: ThemeTokens;
}

function VoiceNoteCard({
  senderRole,
  locale,
  isOffline,
  onQueueOutbox,
  tokens,
}: VoiceNoteCardProps) {
  const [consentGiven, setConsentGiven] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [simulatedDurationSec, setSimulatedDurationSec] = useState(14);
  const [simulatedConfidence, setSimulatedConfidence] = useState(0.54);
  const [manualTextInput, setManualTextInput] = useState("");
  const [showManualBox, setShowManualBox] = useState(false);
  const [validationError, setValidationError] = useState<string | undefined>(
    undefined
  );
  const [notes, setNotes] = useState<VoiceNoteItem[]>([
    {
      id: "vn-101",
      idempotencyKey: "vn-idem-101",
      senderRole: "driver",
      durationSeconds: 12,
      attachmentRef: "att_kna_98f21a",
      syncState: "synced",
      deliveryReceipt: "Read",
      transcript: "Niko karibu na lango la Kakuma 3, dakika tatu.",
      confidence: 0.91,
      locale: "sw-KE",
    },
  ]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      setRecordingSec((sec) => {
        if (sec >= 300) {
          setIsRecording(false);
          return 300;
        }
        return sec + 1;
      });
    }, 300);
    return () => clearInterval(timer);
  }, [isRecording]);

  const handleSendVoiceNote = (overrideSec?: number) => {
    setValidationError(undefined);
    const duration =
      overrideSec ?? (recordingSec > 0 ? recordingSec : simulatedDurationSec);
    if (duration < 1 || duration > 300) {
      setValidationError(
        `422 Validation: Voice note duration must be between 1s and 300s (got ${duration}s).`
      );
      return;
    }
    const id = `vn-${Date.now()}`;
    const idem = `idem-vn-${notes.length + 102}`;
    const nextState: VoiceNoteSyncState = isOffline ? "queued" : "synced";
    const newNote: VoiceNoteItem = {
      id,
      idempotencyKey: idem,
      senderRole,
      durationSeconds: duration,
      attachmentRef: `att_kna_${Math.floor(100000 + Math.random() * 899999)}`,
      syncState: nextState,
      deliveryReceipt: isOffline ? "Local Draft" : "Delivered",
      transcript:
        simulatedConfidence < 0.72
          ? "Meet at green kiosk near Block 5 water tap"
          : "Waiting at Block 5 main gate next to water point",
      confidence: simulatedConfidence,
      locale,
    };
    setNotes((prev) => [newNote, ...prev]);
    setRecordingSec(0);
    setIsRecording(false);
    setShowManualBox(false);

    if (isOffline) {
      onQueueOutbox({
        id: `ob-${id}`,
        type: "VOICE_NOTE",
        summary: `Voice note (${duration}s) · ${newNote.attachmentRef}`,
        status: "Queued — not yet sent",
        createdAt: "Just now",
        idempotencyKey: idem,
        attempts: 0,
      });
    }
  };

  const handleSaveManualOverride = (noteId: string) => {
    if (!manualTextInput.trim()) {
      setValidationError("Enter corrected landmark text before confirming.");
      return;
    }
    setValidationError(undefined);
    setNotes((prev) =>
      prev.map((n) =>
        n.id === noteId
          ? {
              ...n,
              transcript: manualTextInput.trim(),
              confidence: 1.0,
              manualOverride: true,
            }
          : n
      )
    );
    setManualTextInput("");
    setShowManualBox(false);
  };

  return (
    <SectionContainer
      title="Async Voice Notes (1–300s · STT Confidence)"
      badge="Idempotent"
      errorText={validationError}
      tokens={tokens}
    >
      {!consentGiven ? (
        <View
          style={[
            styles.consentBox,
            {
              backgroundColor: tokens.bgScreen,
              borderColor: tokens.borderHairline,
              borderWidth: tokens.borderWidth,
            },
          ]}
        >
          <Text style={[styles.bodySmall, { color: tokens.textPrimary }]}>
            Privacy Notice: Voice notes are uploaded via opaque{" "}
            <Text style={styles.monoInline}>attachment_ref</Text> and retained
            for 72h for trip safety & dispute audit.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setConsentGiven(true)}
            style={[
              styles.primaryActionBtn,
              { backgroundColor: tokens.crimson },
            ]}
          >
            <Text
              style={[
                styles.primaryActionBtnText,
                { color: tokens.crimsonText },
              ]}
            >
              Acknowledge & Enable Voice Notes
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.rowBetweenCenter}>
            <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
              {isRecording
                ? `Recording: ${recordingSec}s / 300s max`
                : `Ready (${simulatedDurationSec}s sample · STT ${(
                    simulatedConfidence * 100
                  ).toFixed(0)}%)`}
            </Text>
            <View style={styles.rowGap6}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setValidationError(undefined);
                  setIsRecording((r) => !r);
                }}
                style={[
                  styles.smallOutlineBtn,
                  {
                    borderColor: tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                    backgroundColor: isRecording
                      ? tokens.error
                      : tokens.bgScreen,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.smallOutlineBtnText,
                    { color: isRecording ? "#FFFFFF" : tokens.textPrimary },
                  ]}
                >
                  {isRecording ? "Stop" : "Record"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => handleSendVoiceNote()}
                style={[
                  styles.smallSolidBtn,
                  { backgroundColor: tokens.crimson },
                ]}
              >
                <Text style={styles.smallSolidBtnText}>
                  {isOffline ? "Queue Offline" : "Send Note"}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.wrapRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => handleSendVoiceNote(0)}
              style={[
                styles.miniPillBtn,
                {
                  borderColor: tokens.error,
                  backgroundColor: tokens.errorSoft,
                },
              ]}
            >
              <Text style={[styles.miniPillText, { color: tokens.error }]}>
                Test &lt;1s (422)
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => handleSendVoiceNote(305)}
              style={[
                styles.miniPillBtn,
                {
                  borderColor: tokens.error,
                  backgroundColor: tokens.errorSoft,
                },
              ]}
            >
              <Text style={[styles.miniPillText, { color: tokens.error }]}>
                Test &gt;300s (422)
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setSimulatedConfidence((c) => (c < 0.72 ? 0.94 : 0.54))
              }
              style={[
                styles.miniPillBtn,
                {
                  borderColor: tokens.cyan,
                  backgroundColor: tokens.cyanSoft,
                },
              ]}
            >
              <Text
                style={[styles.miniPillText, { color: tokens.textPrimary }]}
              >
                Toggle STT ({simulatedConfidence < 0.72 ? "Low 0.54" : "High 0.94"})
              </Text>
            </Pressable>
          </View>

          {notes.map((note) => {
            const lowConfidence = note.confidence < 0.72 && !note.manualOverride;
            return (
              <View
                key={note.id}
                style={[
                  styles.noteItemCard,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: lowConfidence
                      ? tokens.warning
                      : tokens.borderHairline,
                    borderWidth: lowConfidence ? 2 : tokens.borderWidth,
                  },
                ]}
              >
                <View style={styles.rowBetweenCenter}>
                  <Text
                    style={[styles.noteHeaderText, { color: tokens.textPrimary }]}
                  >
                    {note.senderRole.toUpperCase()} · {note.durationSeconds}s ·{" "}
                    {note.attachmentRef}
                  </Text>
                  <Text
                    style={[
                      styles.noteReceiptText,
                      {
                        color:
                          note.syncState === "queued"
                            ? tokens.warning
                            : tokens.success,
                      },
                    ]}
                  >
                    {note.syncState === "queued"
                      ? "Queued"
                      : note.deliveryReceipt}
                  </Text>
                </View>

                <Text
                  style={[styles.noteTranscript, { color: tokens.textPrimary }]}
                >
                  "{note.transcript}"
                </Text>

                <View style={styles.rowBetweenWrap}>
                  <Text
                    style={[
                      styles.captionText,
                      {
                        color: lowConfidence
                          ? tokens.warning
                          : tokens.textSecondary,
                      },
                    ]}
                  >
                    STT Confidence: {note.confidence.toFixed(2)}{" "}
                    {lowConfidence ? "(Low — verify or re-record)" : ""}
                  </Text>
                  {lowConfidence ? (
                    <View style={styles.rowGap6}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setIsRecording(true);
                          setRecordingSec(1);
                        }}
                        style={[
                          styles.miniPillBtn,
                          {
                            borderColor: tokens.borderInput,
                            backgroundColor: tokens.bgInput,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.miniPillText,
                            { color: tokens.textPrimary },
                          ]}
                        >
                          Re-record
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setShowManualBox(true);
                          setManualTextInput(note.transcript);
                        }}
                        style={[
                          styles.miniPillBtn,
                          {
                            borderColor: tokens.cyan,
                            backgroundColor: tokens.cyanSoft,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.miniPillText,
                            { color: tokens.textPrimary },
                          ]}
                        >
                          Type Manually
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                {showManualBox && lowConfidence ? (
                  <View style={styles.rowGap6}>
                    <TextInput
                      value={manualTextInput}
                      onChangeText={setManualTextInput}
                      placeholder="Type exact landmark or note..."
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.manualInput,
                        {
                          backgroundColor: tokens.bgInput,
                          borderColor: tokens.borderInput,
                          borderWidth: tokens.borderWidth,
                          color: tokens.textPrimary,
                        },
                      ]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => handleSaveManualOverride(note.id)}
                      style={[
                        styles.smallSolidBtn,
                        { backgroundColor: tokens.crimson },
                      ]}
                    >
                      <Text style={styles.smallSolidBtnText}>Save</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </>
      )}
    </SectionContainer>
  );
}

/* ============================================================================
 * 5. MAIN KONA TRANSPORT OS PREVIEW (390x844 FRAME + FULL ROLE & OUTBOX ENGINE)
 * ============================================================================ */

type EntryView =
  | "gate"
  | "signup"
  | "guest_quote"
  | "passenger_hub"
  | "driver_hub"
  | "admin_console";

type PassengerTab = "ride" | "activity" | "wallet" | "account";
type DriverTab = "dispatch" | "trip" | "earnings" | "profile";
type AdminTab = "map" | "orders" | "drivers" | "zones" | "system";

const VEHICLE_TIERS: readonly VehicleTier[] = [
  "Boda-Boda",
  "Small Car-Taxi",
  "Minibus/Bus",
  "Cargo-Lorry",
];

const TERRAIN_TYPES: readonly TerrainType[] = ["Paved", "Gravel", "Mud track"];
const LOCALES: readonly LocaleCode[] = ["en-KE", "sw-KE", "so-SO", "ar", "fr"];

const TIER_BASE_KES: Record<VehicleTier, number> = {
  "Boda-Boda": 120,
  "Small Car-Taxi": 320,
  "Minibus/Bus": 550,
  "Cargo-Lorry": 950,
};

const TERRAIN_FACTOR: Record<TerrainType, number> = {
  Paved: 1.0,
  Gravel: 1.25,
  "Mud track": 1.55,
};

export function KonaAppPreview() {
  /* ---------------- Toolbar & Environment Simulation State ---------------- */
  const [runtime, setRuntime] = useState<KonaRuntime | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>("light");
  const [reduceMotion, setReduceMotion] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [lowData, setLowData] = useState<boolean>(false);
  const [locale, setLocale] = useState<LocaleCode>("en-KE");
  const [protocolError, setProtocolError] = useState<ProtocolErrorState | null>(
    null
  );
  const [sessionExpiredModalOpen, setSessionExpiredModalOpen] =
    useState<boolean>(false);

  /* ---------------- Session, RBAC & Onboarding State ---------------- */
  const [view, setView] = useState<EntryView>("gate");
  const [session, setSession] = useState<CachedSessionEnvelope | null>(null);
  const [selectedAccountType, setSelectedAccountType] = useState<
    "passenger" | "driver"
  >("passenger");
  const [phoneInput, setPhoneInput] = useState<string>("+254712345678");
  const [fullNameInput, setFullNameInput] = useState<string>(
    "Amina Wanjiku"
  );
  const [emailInput, setEmailInput] = useState<string>("amina@kona.example");
  const [idType, setIdType] = useState<IdDocumentType>("National ID");
  const [idNumber, setIdNumber] = useState<string>("29841055");
  const [addressInput, setAddressInput] = useState<string>(
    "Kakuma 3, Zone 2, Block 5"
  );
  const [landmarkInput, setLandmarkInput] = useState<string>(
    "Near Central Water Kiosk"
  );
  const [emergencyContact, setEmergencyContact] = useState<string>(
    "+254701998877"
  );
  const [paymentPref, setPaymentPref] = useState<"M-Pesa" | "Cash">("M-Pesa");
  const [driverTier, setDriverTier] = useState<VehicleTier>("Boda-Boda");
  const [driverTerrains, setDriverTerrains] = useState<TerrainType[]>([
    "Paved",
    "Gravel",
  ]);
  const [plateNumber, setPlateNumber] = useState<string>("KMDS 412B");
  const [chassisNumber, setChassisNumber] = useState<string>(
    "MD625HF18M1A09412"
  );
  const [licenceNumber, setLicenceNumber] = useState<string>("DL-KE-883410");
  const [driverApprovalState, setDriverApprovalState] = useState<
    "pending_kyc" | "approved" | "suspended"
  >("pending_kyc");
  const [onboardingError, setOnboardingError] = useState<string | undefined>(
    undefined
  );

  /* ---------------- Passenger / Guest Booking & Settlement State ---------------- */
  const [passengerTab, setPassengerTab] = useState<PassengerTab>("ride");
  const [pickupLoc, setPickupLoc] = useState<VerifiedLocation>(
    DEFAULT_LOCATIONS.pickup
  );
  const [destLoc, setDestLoc] = useState<VerifiedLocation>(
    DEFAULT_LOCATIONS.destination
  );
  const [tier, setTier] = useState<VehicleTier>("Boda-Boda");
  const [terrain, setTerrain] = useState<TerrainType>("Gravel");
  const [orderMode, setOrderMode] = useState<OrderMode>("Normal");
  const [quoteFareKes, setQuoteFareKes] = useState<number>(150);
  const [bookingStatus, setBookingStatus] = useState<
    "idle" | "quoted" | "booked_queued" | "assigned" | "in_trip" | "completed"
  >("idle");
  const [paymentMethod, setPaymentMethod] = useState<"M-Pesa" | "Cash">(
    "M-Pesa"
  );
  const [paymentStatus, setPaymentStatus] = useState<
    | "unpaid"
    | "stk_pending"
    | "escrow_locked"
    | "split_settled"
    | "cash_recorded"
    | "timeout_reversed"
  >("unpaid");
  const [cueVersion, setCueVersion] = useState<number>(1);
  const [tripHistory, setTripHistory] = useState<TripHistoryRecord[]>([
    {
      id: "TRP-9041",
      routeLabel: "Kakuma 3 Z2 B5 -> Kakuma Town Market",
      tier: "Boda-Boda",
      terrain: "Gravel",
      fareKes: 150,
      status: "Completed",
      paymentMethod: "M-Pesa",
      timestamp: "Today · 09:40",
    },
  ]);

  /* ---------------- Driver State ---------------- */
  const [driverTab, setDriverTab] = useState<DriverTab>("dispatch");
  const [driverOnline, setDriverOnline] = useState<boolean>(true);
  const [dispatchIdx, setDispatchIdx] = useState<number>(0);
  const [activeTripStage, setActiveTripStage] = useState<
    "assigned" | "en_route_pickup" | "in_trip" | "completed"
  >("assigned");
  const [driverFeedback, setDriverFeedback] = useState<string | undefined>(
    undefined
  );

  /* ---------------- Admin Console State ---------------- */
  const [adminTab, setAdminTab] = useState<AdminTab>("map");
  const [adminDrivers, setAdminDrivers] = useState<AdminDriverRecord[]>([
    {
      driverId: "DRV-201",
      name: "Samuel Lokoru",
      tier: "Boda-Boda",
      plate: "KMDS 412B",
      licence: "DL-KE-883410",
      status: "pending_kyc",
    },
    {
      driverId: "DRV-202",
      name: "Fatuma Hassan",
      tier: "Small Car-Taxi",
      plate: "KDN 819M",
      licence: "DL-KE-552901",
      status: "approved",
    },
  ]);
  const [adminZones, setAdminZones] = useState<AdminZoneRule[]>([
    {
      zoneId: "ZN-KAK-3",
      name: "Kakuma 3 & Zone 2 Corridor",
      baseFareKes: 120,
      terrainMultiplier: "1.25x Gravel / 1.55x Mud",
      emergencySurchargeKes: 150,
      active: true,
    },
    {
      zoneId: "ZN-KAL-1",
      name: "Kalobeyei Settlement Link",
      baseFareKes: 220,
      terrainMultiplier: "1.30x Gravel",
      emergencySurchargeKes: 200,
      active: true,
    },
  ]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([
    {
      id: "AUD-10",
      actorId: "ADM-01",
      action: "VERIFIED_CORRIDOR_TARIFF",
      targetId: "ZN-KAK-3",
      timestamp: "10:15 EAT",
    },
  ]);
  const [pendingAdminConfirm, setPendingAdminConfirm] = useState<{
    actionLabel: string;
    detail: string;
    onConfirm: () => void;
  } | null>(null);

  /* ---------------- Persistent FIFO Outbox Queue ---------------- */
  const [outbox, setOutbox] = useState<OutboxQueueItem[]>([
    {
      id: "ob-seed-1",
      type: "RIDE_ORDER",
      summary: "Quote/Order · Boda-Boda · Kakuma 3 Z2 -> Market",
      status: "Queued — not yet sent",
      createdAt: "09:12",
      idempotencyKey: "idem-order-9041",
      attempts: 1,
    },
  ]);

  useEffect(() => {
    let active = true;
    void getKonaRuntime()
      .then((nextRuntime) => {
        if (!active) return;
        setRuntime(nextRuntime);
        nextRuntime.sessionManager.setUnauthorizedHandler(() => {
          if (active) setSessionExpiredModalOpen(true);
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setProtocolError({
            code: "503",
            title: "Runtime unavailable",
            detail:
              error instanceof Error
                ? error.message
                : "The live KONA runtime could not be initialized.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const tokens = useMemo(() => getThemeTokens(themeMode), [themeMode]);
  const currentDispatchOrder =
    DRIVER_DISPATCH_QUEUE[dispatchIdx % DRIVER_DISPATCH_QUEUE.length];

  const appendAudit = (action: string, targetId: string) => {
    setAuditLogs((prev) => [
      {
        id: `AUD-${Date.now().toString().slice(-4)}`,
        actorId: session?.userId ?? "ADM-01",
        action,
        targetId,
        timestamp: "Just now",
      },
      ...prev,
    ]);
  };

  const enqueueOutboxItem = (item: OutboxQueueItem) => {
    setOutbox((prev) => [...prev, item]);
    setSession((prev) =>
      prev ? { ...prev, outboxCount: prev.outboxCount + 1 } : prev
    );
  };

  const handleFlushOutbox = () => {
    if (sessionExpiredModalOpen) {
      setProtocolError({
        code: "429",
        title: "Outbox Paused · 401 Session Expired",
        detail:
          "Renew or recover your session first before flushing queued FIFO operations.",
      });
      return;
    }
    if (isOffline) {
      setOutbox((prev) =>
        prev.map((entry, idx) =>
          idx === 0 && entry.status === "Queued — not yet sent"
            ? {
                ...entry,
                status: "Failed — tap retry",
                attempts: entry.attempts + 1,
              }
            : entry
        )
      );
      return;
    }
    setOutbox((prev) =>
      prev.map((entry) => ({
        ...entry,
        status: "Synced",
        attempts: entry.attempts + 1,
      }))
    );
    setSession((prev) => (prev ? { ...prev, outboxCount: 0 } : prev));
  };

  const handleRetrySingleOutbox = (itemId: string) => {
    if (sessionExpiredModalOpen || isOffline) return;
    setOutbox((prev) =>
      prev.map((entry) =>
        entry.id === itemId
          ? { ...entry, status: "Synced", attempts: entry.attempts + 1 }
          : entry
      )
    );
  };

  /* ---------------- Auth & Role Gate Handlers ---------------- */
  const enterAsGuest = async () => {
    setProtocolError(null);
    if (runtime?.apiClient) {
      try {
        await runtime.apiClient.createGuestSession({
          preferredLocale: locale,
        });
        const identity = await runtime.apiClient.getSessionIdentity();
        if (!identity || identity.role !== "guest") {
          throw new Error("The live guest session could not be restored.");
        }
        const guestEnv: CachedSessionEnvelope = {
          userId: identity.userId,
          fullName: "Guest Rider",
          phone: "Unverified Guest",
          role: "guest",
          permissions: ROLE_PERMISSIONS.guest,
          cachedAt: "Just now",
          outboxCount: outbox.filter((i) => i.status !== "Synced").length,
        };
        setSession(guestEnv);
        setView("guest_quote");
        return;
      } catch (error) {
        setProtocolError({
          code: "503",
          title: "Guest session unavailable",
          detail:
            error instanceof Error
              ? error.message
              : "The guest session could not be created.",
        });
        return;
      }
    }
    const guestEnv: CachedSessionEnvelope = {
      userId: "USR-GUEST-01",
      fullName: "Guest Rider",
      phone: "Unverified Guest",
      role: "guest",
      permissions: ROLE_PERMISSIONS.guest,
      cachedAt: "Just now",
      outboxCount: outbox.filter((i) => i.status !== "Synced").length,
    };
    setSession(guestEnv);
    setView("guest_quote");
  };

  const enterAdminDirect = () => {
    setProtocolError(null);
    const adminEnv: CachedSessionEnvelope = {
      userId: "ADM-01",
      fullName: "KONA Dispatch Admin",
      phone: "+254700000001",
      email: "ops@kona.example",
      role: "admin",
      permissions: ROLE_PERMISSIONS.admin,
      cachedAt: "Just now",
      outboxCount: outbox.filter((i) => i.status !== "Synced").length,
    };
    setSession(adminEnv);
    setView("admin_console");
  };

  const handleCompleteSignup = () => {
    setOnboardingError(undefined);
    if (!fullNameInput.trim()) {
      setOnboardingError("Full name is required to create a KONA account.");
      return;
    }
    if (!phoneInput.trim() || phoneInput.trim().length < 7) {
      setOnboardingError("Valid phone number is required for OTP / SMS.");
      return;
    }
    if (!idNumber.trim()) {
      setOnboardingError(`${idType} number is required for KYC verification.`);
      return;
    }
    if (!addressInput.trim()) {
      setOnboardingError("Residential / operational address is required.");
      return;
    }

    if (selectedAccountType === "driver") {
      if (!plateNumber.trim() || !chassisNumber.trim() || !licenceNumber.trim()) {
        setOnboardingError(
          "Driver onboarding requires Vehicle Plate, Chassis/VIN, and Driver Licence."
        );
        return;
      }
      const env: CachedSessionEnvelope = {
        userId: "DRV-NEW-01",
        fullName: fullNameInput.trim(),
        phone: phoneInput.trim(),
        email: emailInput.trim() || undefined,
        role: "driver",
        permissions: ROLE_PERMISSIONS.driver,
        driverApprovalStatus: driverApprovalState,
        vehicleTier: driverTier,
        terrainReadiness: driverTerrains,
        idType,
        idNumber: idNumber.trim(),
        address: addressInput.trim(),
        plateNumber: plateNumber.trim(),
        chassisNumber: chassisNumber.trim(),
        licenceNumber: licenceNumber.trim(),
        cachedAt: "Just now",
        outboxCount: outbox.filter((i) => i.status !== "Synced").length,
      };
      setSession(env);
      setDriverTab("dispatch");
      setView("driver_hub");
      return;
    }

    const paxEnv: CachedSessionEnvelope = {
      userId: "PAX-NEW-01",
      fullName: fullNameInput.trim(),
      phone: phoneInput.trim(),
      email: emailInput.trim() || undefined,
      role: "passenger",
      permissions: ROLE_PERMISSIONS.passenger,
      idType,
      idNumber: idNumber.trim(),
      address: addressInput.trim(),
      preferredLandmark: landmarkInput.trim(),
      emergencyContact: emergencyContact.trim(),
      paymentPreference: paymentPref,
      cachedAt: "Just now",
      outboxCount: outbox.filter((i) => i.status !== "Synced").length,
    };
    setSession(paxEnv);
    setPassengerTab("ride");
    setView("passenger_hub");
  };

  /* ---------------- Fare Quote & Booking Handlers ---------------- */
  const computeFareKes = (
    nextTier: VehicleTier,
    nextTerrain: TerrainType,
    nextMode: OrderMode
  ): number => {
    const base = TIER_BASE_KES[nextTier];
    const mult = TERRAIN_FACTOR[nextTerrain];
    const emergencyAdd = nextMode === "Emergency" ? 150 : 0;
    return Math.round(base * mult) + emergencyAdd;
  };

  const handleRequestQuote = () => {
    setProtocolError(null);
    if (tier === "Cargo-Lorry" && terrain === "Mud track") {
      setProtocolError(PROTOCOL_ERROR_PRESETS["422"]);
      return;
    }
    const fare = computeFareKes(tier, terrain, orderMode);
    setQuoteFareKes(fare);
    setBookingStatus("quoted");
    setCueVersion((v) => v + 1);
  };

  const handleConfirmBooking = () => {
    setProtocolError(null);
    if (!can(session, "ride:book")) {
      setProtocolError({
        code: "422",
        title: "Sign Up Required to Book Ride",
        detail:
          "Guest mode supports fare quotes & Voice Assist. Create a Passenger account to dispatch rides and lock M-Pesa escrow.",
      });
      return;
    }
    const fare = computeFareKes(tier, terrain, orderMode);
    setQuoteFareKes(fare);
    setCueVersion((v) => v + 1);

    if (isOffline) {
      setBookingStatus("booked_queued");
      enqueueOutboxItem({
        id: `ob-ride-${Date.now().toString().slice(-4)}`,
        type: "RIDE_ORDER",
        summary: `${orderMode} ${tier} · ${pickupLoc.label} -> ${destLoc.label} (KES ${fare})`,
        status: "Queued — not yet sent",
        createdAt: "Just now",
        idempotencyKey: `idem-ride-${Date.now().toString().slice(-5)}`,
        attempts: 0,
      });
      setTripHistory((prev) => [
        {
          id: `TRP-${Date.now().toString().slice(-4)}`,
          routeLabel: `${pickupLoc.label} -> ${destLoc.label}`,
          tier,
          terrain,
          fareKes: fare,
          status: "Queued Sync",
          paymentMethod,
          timestamp: "Queued offline",
        },
        ...prev,
      ]);
      return;
    }

    setBookingStatus("assigned");
  };

  /* ---------------- Top Simulation Toolbar ---------------- */
  const renderSimulationToolbar = () => (
    <View style={styles.simToolbarCard}>
      <View style={styles.simTitleRow}>
        <View style={styles.simBrandPill}>
          <Text style={styles.simBrandPillText}>KONA OS</Text>
        </View>
        <Text style={styles.simTitleLabel}>
          Uber-Style Live Preview (390×844)
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.simChipScroll}
      >
        {(["light", "dark", "high-contrast"] as const).map((m) => {
          const active = themeMode === m;
          const label =
            m === "light"
              ? "LIGHT"
              : m === "dark"
                ? "DARK"
                : "HIGH-CONTRAST";
          return (
            <Pressable
              key={m}
              accessibilityRole="button"
              onPress={() => setThemeMode(m)}
              style={[
                styles.simChip,
                active ? styles.simChipCrimsonActive : styles.simChipDark,
              ]}
            >
              <Text style={styles.simChipText}>{label}</Text>
            </Pressable>
          );
        })}

        <Pressable
          accessibilityRole="button"
          onPress={() => setReduceMotion((r) => !r)}
          style={[
            styles.simChip,
            reduceMotion ? styles.simChipCyanActive : styles.simChipDark,
          ]}
        >
          <Text style={styles.simChipText}>
            {reduceMotion ? "MOTION: 0MS" : "MOTION: NORMAL"}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setIsOffline((o) => !o)}
          style={[
            styles.simChip,
            isOffline ? styles.simChipAmberActive : styles.simChipDark,
          ]}
        >
          <Text style={styles.simChipText}>
            {isOffline ? "OFFLINE" : "ONLINE"}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setLowData((l) => !l)}
          style={[
            styles.simChip,
            lowData ? styles.simChipCyanActive : styles.simChipDark,
          ]}
        >
          <Text style={styles.simChipText}>
            {lowData ? "LOW-DATA ON" : "LOW-DATA OFF"}
          </Text>
        </Pressable>

        {(["422", "429", "503"] as const).map((code) => {
          const active = protocolError?.code === code;
          return (
            <Pressable
              key={code}
              accessibilityRole="button"
              onPress={() =>
                setProtocolError((prev) =>
                  prev?.code === code ? null : PROTOCOL_ERROR_PRESETS[code]
                )
              }
              style={[
                styles.simChip,
                code === "422" && !active
                  ? styles.simChipErrorSoft
                  : active
                    ? styles.simChipCrimsonActive
                    : styles.simChipDark,
              ]}
            >
              <Text style={styles.simChipText}>{code}</Text>
            </Pressable>
          );
        })}

        <Pressable
          accessibilityRole="button"
          onPress={enterAdminDirect}
          style={[styles.simChip, styles.simChipAdminOutline]}
        >
          <Text style={[styles.simChipText, { color: "#22D3EE" }]}>
            ADMIN ROLE
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setSessionExpiredModalOpen(true)}
          style={[styles.simChip, styles.simChip401Outline]}
        >
          <Text style={[styles.simChipText, { color: "#F59E0B" }]}>
            401 SHEET
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );

  /* ---------------- Screen 1: Entry Gate ---------------- */
  const renderEntryGate = () => (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <TopBackHeader
        title="KONA Entry Gate"
        subtitle="Role-Gated Onboarding"
        rightBadge={isOffline ? "OFFLINE" : "ONLINE"}
        tokens={tokens}
      />

      <SectionContainer
        title="1. Account Type (Passenger or Driver)"
        badge="RBAC Gate"
        protocolError={protocolError}
        onDismissProtocolError={() => setProtocolError(null)}
        tokens={tokens}
      >
        <View style={styles.rowGap8}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelectedAccountType("passenger")}
            style={[
              styles.roleChoiceCard,
              styles.flex1,
              {
                backgroundColor:
                  selectedAccountType === "passenger"
                    ? tokens.cyanSoft
                    : tokens.bgScreen,
                borderColor:
                  selectedAccountType === "passenger"
                    ? tokens.cyan
                    : tokens.borderInput,
                borderWidth: selectedAccountType === "passenger" ? 2 : 1,
              },
            ]}
          >
            <Text
              style={[styles.roleChoiceTitle, { color: tokens.textPrimary }]}
            >
              Passenger
            </Text>
            <Text
              style={[styles.roleChoiceSub, { color: tokens.textSecondary }]}
            >
              Rides, voice & M-Pesa
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setSelectedAccountType("driver")}
            style={[
              styles.roleChoiceCard,
              styles.flex1,
              {
                backgroundColor:
                  selectedAccountType === "driver"
                    ? tokens.cyanSoft
                    : tokens.bgScreen,
                borderColor:
                  selectedAccountType === "driver"
                    ? tokens.cyan
                    : tokens.borderInput,
                borderWidth: selectedAccountType === "driver" ? 2 : 1,
              },
            ]}
          >
            <Text
              style={[styles.roleChoiceTitle, { color: tokens.textPrimary }]}
            >
              Driver
            </Text>
            <Text
              style={[styles.roleChoiceSub, { color: tokens.textSecondary }]}
            >
              Dispatch, tier & trips
            </Text>
          </Pressable>
        </View>
      </SectionContainer>

      <SectionContainer
        title="2. Phone Sign In / Quick Start"
        badge="OTP Ready"
        tokens={tokens}
      >
        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          Phone Number
        </Text>
        <TextInput
          value={phoneInput}
          onChangeText={setPhoneInput}
          placeholder="+2547..."
          placeholderTextColor={tokens.textMuted}
          keyboardType="phone-pad"
          style={[
            styles.textInputBox,
            {
              backgroundColor: tokens.bgInput,
              borderColor: tokens.borderInput,
              borderWidth: tokens.borderWidth,
              color: tokens.textPrimary,
            },
          ]}
        />

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setOnboardingError(undefined);
            setView("signup");
          }}
          style={[
            styles.primaryActionBtn,
            { backgroundColor: tokens.crimson },
          ]}
        >
          <Text
            style={[
              styles.primaryActionBtnText,
              { color: tokens.crimsonText },
            ]}
          >
            Continue to {selectedAccountType === "driver" ? "Driver" : "Passenger"} Sign Up
          </Text>
        </Pressable>

        <View style={styles.rowGap8}>
          <Pressable
            accessibilityRole="button"
            onPress={enterAsGuest}
            style={[
              styles.secondaryActionBtn,
              styles.flex1,
              {
                backgroundColor: tokens.bgScreen,
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
              },
            ]}
          >
            <Text
              style={[
                styles.secondaryActionBtnText,
                { color: tokens.textPrimary },
              ]}
            >
              Guest Quote Mode
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={enterAdminDirect}
            style={[
              styles.secondaryActionBtn,
              {
                backgroundColor: tokens.bgScreen,
                borderColor: tokens.cyan,
                borderWidth: tokens.borderWidth,
              },
            ]}
          >
            <Text
              style={[
                styles.secondaryActionBtnText,
                { color: tokens.textPrimary },
              ]}
            >
              Admin Ops
            </Text>
          </Pressable>
        </View>
      </SectionContainer>

      <SectionContainer
        title="Locale & Offline Resilience"
        badge={locale}
        tokens={tokens}
      >
        <View style={styles.wrapRow}>
          {LOCALES.map((loc) => {
            const active = locale === loc;
            return (
              <Pressable
                key={loc}
                accessibilityRole="button"
                onPress={() => setLocale(loc)}
                style={[
                  styles.chipButton,
                  {
                    backgroundColor: active ? tokens.cyanSoft : tokens.bgScreen,
                    borderColor: active ? tokens.cyan : tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.chipButtonText, { color: tokens.textPrimary }]}
                >
                  {loc}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </SectionContainer>
    </ScrollView>
  );

  /* ---------------- Screen 2: Role-Specific Sign Up ---------------- */
  const renderSignup = () => (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <TopBackHeader
        title={
          selectedAccountType === "driver"
            ? "Driver KYC & Fleet Sign Up"
            : "Passenger Account Sign Up"
        }
        subtitle="Role-Locked Onboarding"
        onBack={() => setView("gate")}
        tokens={tokens}
      />

      <SectionContainer
        title="Identity & Contact"
        errorText={onboardingError}
        tokens={tokens}
      >
        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          Full Name
        </Text>
        <TextInput
          value={fullNameInput}
          onChangeText={setFullNameInput}
          placeholder="Full name"
          placeholderTextColor={tokens.textMuted}
          style={[
            styles.textInputBox,
            {
              backgroundColor: tokens.bgInput,
              borderColor: tokens.borderInput,
              borderWidth: tokens.borderWidth,
              color: tokens.textPrimary,
            },
          ]}
        />

        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          Phone Number
        </Text>
        <TextInput
          value={phoneInput}
          onChangeText={setPhoneInput}
          keyboardType="phone-pad"
          placeholderTextColor={tokens.textMuted}
          style={[
            styles.textInputBox,
            {
              backgroundColor: tokens.bgInput,
              borderColor: tokens.borderInput,
              borderWidth: tokens.borderWidth,
              color: tokens.textPrimary,
            },
          ]}
        />

        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          Email (Optional)
        </Text>
        <TextInput
          value={emailInput}
          onChangeText={setEmailInput}
          keyboardType="email-address"
          placeholderTextColor={tokens.textMuted}
          style={[
            styles.textInputBox,
            {
              backgroundColor: tokens.bgInput,
              borderColor: tokens.borderInput,
              borderWidth: tokens.borderWidth,
              color: tokens.textPrimary,
            },
          ]}
        />

        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          ID Document Type
        </Text>
        <View style={styles.wrapRow}>
          {(
            [
              "National ID",
              "Refugee ID / Manifest No.",
              "Passport",
            ] as const
          ).map((doc) => {
            const active = idType === doc;
            return (
              <Pressable
                key={doc}
                accessibilityRole="button"
                onPress={() => setIdType(doc)}
                style={[
                  styles.chipButton,
                  {
                    backgroundColor: active ? tokens.cyanSoft : tokens.bgScreen,
                    borderColor: active ? tokens.cyan : tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.chipButtonText, { color: tokens.textPrimary }]}
                >
                  {doc}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          {idType} Number
        </Text>
        <TextInput
          value={idNumber}
          onChangeText={setIdNumber}
          placeholderTextColor={tokens.textMuted}
          style={[
            styles.textInputBox,
            {
              backgroundColor: tokens.bgInput,
              borderColor: tokens.borderInput,
              borderWidth: tokens.borderWidth,
              color: tokens.textPrimary,
            },
          ]}
        />

        <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
          Address / Camp Zone & Block
        </Text>
        <TextInput
          value={addressInput}
          onChangeText={setAddressInput}
          placeholderTextColor={tokens.textMuted}
          style={[
            styles.textInputBox,
            {
              backgroundColor: tokens.bgInput,
              borderColor: tokens.borderInput,
              borderWidth: tokens.borderWidth,
              color: tokens.textPrimary,
            },
          ]}
        />
      </SectionContainer>

      {selectedAccountType === "passenger" ? (
        <SectionContainer title="Passenger Preferences" tokens={tokens}>
          <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
            Preferred Landmark
          </Text>
          <TextInput
            value={landmarkInput}
            onChangeText={setLandmarkInput}
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.textInputBox,
              {
                backgroundColor: tokens.bgInput,
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
                color: tokens.textPrimary,
              },
            ]}
          />
          <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
            Emergency Contact
          </Text>
          <TextInput
            value={emergencyContact}
            onChangeText={setEmergencyContact}
            keyboardType="phone-pad"
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.textInputBox,
              {
                backgroundColor: tokens.bgInput,
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
                color: tokens.textPrimary,
              },
            ]}
          />
          <View style={styles.rowGap8}>
            {(["M-Pesa", "Cash"] as const).map((pm) => (
              <Pressable
                key={pm}
                accessibilityRole="button"
                onPress={() => {
                  setPaymentPref(pm);
                  setPaymentMethod(pm);
                }}
                style={[
                  styles.chipButton,
                  styles.flex1,
                  {
                    backgroundColor:
                      paymentPref === pm ? tokens.cyanSoft : tokens.bgScreen,
                    borderColor:
                      paymentPref === pm ? tokens.cyan : tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.chipButtonText, { color: tokens.textPrimary }]}
                >
                  {pm}
                </Text>
              </Pressable>
            ))}
          </View>
        </SectionContainer>
      ) : (
        <SectionContainer title="Vehicle Tier, Terrain & KYC" tokens={tokens}>
          <View style={styles.wrapRow}>
            {VEHICLE_TIERS.map((vt) => (
              <Pressable
                key={vt}
                accessibilityRole="button"
                onPress={() => setDriverTier(vt)}
                style={[
                  styles.chipButton,
                  {
                    backgroundColor:
                      driverTier === vt ? tokens.cyanSoft : tokens.bgScreen,
                    borderColor:
                      driverTier === vt ? tokens.cyan : tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.chipButtonText, { color: tokens.textPrimary }]}
                >
                  {vt}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.wrapRow}>
            {TERRAIN_TYPES.map((tr) => {
              const active = driverTerrains.includes(tr);
              return (
                <Pressable
                  key={tr}
                  accessibilityRole="button"
                  onPress={() =>
                    setDriverTerrains((prev) =>
                      prev.includes(tr)
                        ? prev.filter((x) => x !== tr)
                        : [...prev, tr]
                    )
                  }
                  style={[
                    styles.chipButton,
                    {
                      backgroundColor: active ? tokens.cyanSoft : tokens.bgScreen,
                      borderColor: active ? tokens.cyan : tokens.borderInput,
                      borderWidth: tokens.borderWidth,
                    },
                  ]}
                >
                  <Text
                    style={[styles.chipButtonText, { color: tokens.textPrimary }]}
                  >
                    {tr}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.fieldLabel, { color: tokens.textSecondary }]}>
            Plate Number · Chassis / VIN · Licence
          </Text>
          <TextInput
            value={plateNumber}
            onChangeText={setPlateNumber}
            placeholder="Plate"
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.textInputBox,
              {
                backgroundColor: tokens.bgInput,
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
                color: tokens.textPrimary,
              },
            ]}
          />
          <TextInput
            value={chassisNumber}
            onChangeText={setChassisNumber}
            placeholder="Chassis / VIN"
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.textInputBox,
              {
                backgroundColor: tokens.bgInput,
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
                color: tokens.textPrimary,
              },
            ]}
          />
          <TextInput
            value={licenceNumber}
            onChangeText={setLicenceNumber}
            placeholder="Licence Number"
            placeholderTextColor={tokens.textMuted}
            style={[
              styles.textInputBox,
              {
                backgroundColor: tokens.bgInput,
                borderColor: tokens.borderInput,
                borderWidth: tokens.borderWidth,
                color: tokens.textPrimary,
              },
            ]}
          />

          <View style={styles.wrapRow}>
            {(["pending_kyc", "approved"] as const).map((st) => (
              <Pressable
                key={st}
                accessibilityRole="button"
                onPress={() => setDriverApprovalState(st)}
                style={[
                  styles.chipButton,
                  {
                    backgroundColor:
                      driverApprovalState === st
                        ? tokens.cyanSoft
                        : tokens.bgScreen,
                    borderColor:
                      driverApprovalState === st
                        ? tokens.cyan
                        : tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.chipButtonText, { color: tokens.textPrimary }]}
                >
                  KYC: {st}
                </Text>
              </Pressable>
            ))}
          </View>
        </SectionContainer>
      )}

      <Pressable
        accessibilityRole="button"
        onPress={handleCompleteSignup}
        style={[
          styles.primaryActionBtn,
          { backgroundColor: tokens.crimson },
        ]}
      >
        <Text
          style={[styles.primaryActionBtnText, { color: tokens.crimsonText }]}
        >
          Create {selectedAccountType === "driver" ? "Driver" : "Passenger"} Account
        </Text>
      </Pressable>
    </ScrollView>
  );

  /* ---------------- Shared Fare & Route Builder (Guest + Passenger) ---------------- */
  const renderFareBuilder = (isGuestView: boolean) => {
    const estimatedFare = computeFareKes(tier, terrain, orderMode);
    return (
      <>
        <VoiceLocationCaptureCard
          fieldLabel="Pickup Location"
          fieldKey="pickup"
          locale={locale}
          isOffline={isOffline}
          value={pickupLoc}
          onConfirmLocation={(loc) => {
            setPickupLoc(loc);
            setCueVersion((v) => v + 1);
          }}
          tokens={tokens}
        />

        <VoiceLocationCaptureCard
          fieldLabel="Destination"
          fieldKey="destination"
          locale={locale}
          isOffline={isOffline}
          value={destLoc}
          onConfirmLocation={(loc) => {
            setDestLoc(loc);
            setCueVersion((v) => v + 1);
          }}
          tokens={tokens}
        />

        <SectionContainer
          title="Vehicle Tier, Terrain & Mode"
          badge={`KES ${estimatedFare}`}
          protocolError={protocolError}
          onDismissProtocolError={() => setProtocolError(null)}
          tokens={tokens}
        >
          <View style={styles.wrapRow}>
            {VEHICLE_TIERS.map((vt) => {
              const active = tier === vt;
              return (
                <Pressable
                  key={vt}
                  accessibilityRole="button"
                  onPress={() => setTier(vt)}
                  style={[
                    styles.chipButton,
                    {
                      backgroundColor: active ? tokens.cyanSoft : tokens.bgScreen,
                      borderColor: active ? tokens.cyan : tokens.borderInput,
                      borderWidth: tokens.borderWidth,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipButtonText,
                      { color: tokens.textPrimary },
                    ]}
                  >
                    {vt}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.wrapRow}>
            {TERRAIN_TYPES.map((tr) => {
              const active = terrain === tr;
              return (
                <Pressable
                  key={tr}
                  accessibilityRole="button"
                  onPress={() => setTerrain(tr)}
                  style={[
                    styles.chipButton,
                    {
                      backgroundColor: active ? tokens.cyanSoft : tokens.bgScreen,
                      borderColor: active ? tokens.cyan : tokens.borderInput,
                      borderWidth: tokens.borderWidth,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipButtonText,
                      { color: tokens.textPrimary },
                    ]}
                  >
                    {tr}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.rowGap8}>
            {(["Normal", "Emergency"] as const).map((md) => {
              const active = orderMode === md;
              return (
                <Pressable
                  key={md}
                  accessibilityRole="button"
                  onPress={() => setOrderMode(md)}
                  style={[
                    styles.chipButton,
                    styles.flex1,
                    {
                      backgroundColor:
                        md === "Emergency" && active
                          ? tokens.errorSoft
                          : active
                            ? tokens.cyanSoft
                            : tokens.bgScreen,
                      borderColor:
                        md === "Emergency" && active
                          ? tokens.error
                          : active
                            ? tokens.cyan
                            : tokens.borderInput,
                      borderWidth: tokens.borderWidth,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipButtonText,
                      {
                        color:
                          md === "Emergency" && active
                            ? tokens.error
                            : tokens.textPrimary,
                      },
                    ]}
                  >
                    {md}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.rowGap8}>
            <Pressable
              accessibilityRole="button"
              onPress={handleRequestQuote}
              style={[
                styles.secondaryActionBtn,
                styles.flex1,
                {
                  backgroundColor: tokens.bgScreen,
                  borderColor: tokens.borderInput,
                  borderWidth: tokens.borderWidth,
                },
              ]}
            >
              <Text
                style={[
                  styles.secondaryActionBtnText,
                  { color: tokens.textPrimary },
                ]}
              >
                Get Quote (KES {estimatedFare})
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={
                isGuestView
                  ? () => {
                      setSelectedAccountType("passenger");
                      setView("signup");
                    }
                  : handleConfirmBooking
              }
              style={[
                styles.primaryActionBtn,
                styles.flex1,
                { backgroundColor: tokens.crimson },
              ]}
            >
              <Text
                style={[
                  styles.primaryActionBtnText,
                  { color: tokens.crimsonText },
                ]}
              >
                {isGuestView
                  ? "Sign Up to Book"
                  : isOffline
                    ? "Queue Ride Order"
                    : "Confirm & Dispatch"}
              </Text>
            </Pressable>
          </View>

          <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
            Status: {bookingStatus} · Quoted Fare: KES {quoteFareKes}
          </Text>
        </SectionContainer>

        {!lowData ? (
          <SectionContainer
            title="Corridor Map & Route Pin Preview"
            badge={isOffline ? "Offline Pin" : "Live Corridor"}
            tokens={tokens}
          >
            <View
              style={[
                styles.mapBox,
                {
                  backgroundColor: tokens.mapCanvas,
                  borderColor: tokens.borderHairline,
                },
              ]}
            >
              <Text
                style={[styles.mapPinLabel, { color: tokens.textPrimary }]}
              >
                A · {pickupLoc.label}
              </Text>
              <Text
                style={[styles.mapPinLabel, { color: tokens.crimson }]}
              >
                B · {destLoc.label}
              </Text>
              <Text
                style={[styles.captionText, { color: tokens.textSecondary }]}
              >
                {tier} · {terrain} · {orderMode}
              </Text>
            </View>
          </SectionContainer>
        ) : null}

        <TtsReadoutCard
          locale={locale}
          summaryText={`${orderMode} ${tier} from ${pickupLoc.label} to ${destLoc.label}. Fare KES ${estimatedFare}.`}
          isOffline={isOffline}
          cueVersion={cueVersion}
          tripStageLabel={bookingStatus}
          pickupLandmark={pickupLoc.label}
          onRefreshCue={() => setCueVersion((v) => v + 1)}
          tokens={tokens}
        />

        <VoiceNoteCard
          senderRole="passenger"
          locale={locale}
          isOffline={isOffline}
          onQueueOutbox={enqueueOutboxItem}
          tokens={tokens}
        />
      </>
    );
  };

  /* ---------------- Screen 3: Guest Quote View ---------------- */
  const renderGuestQuote = () => (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <TopBackHeader
        title="KONA Guest Fare & Voice Quote"
        subtitle="Role: guest · ride:quote & voice:assist"
        onBack={() => setView("gate")}
        rightBadge="SIGN UP"
        onRightBadgePress={() => {
          setSelectedAccountType("passenger");
          setView("signup");
        }}
        tokens={tokens}
      />
      {renderFareBuilder(true)}
    </ScrollView>
  );

  /* ---------------- Screen 4: Passenger Hub ---------------- */
  const renderPassengerHub = () => (
    <View style={styles.flex1}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <TopBackHeader
          title="KONA Passenger Hub"
          subtitle={`${session?.fullName ?? "Passenger"} · Role: passenger`}
          onBack={() => setView("gate")}
          rightBadge="SOS"
          onRightBadgePress={() =>
            setProtocolError({
              code: "503",
              title: "SOS Safety Alert Armed",
              detail: `Emergency contact ${
                emergencyContact || "+254701998877"
              } & corridor dispatch notified via SMS/USSD fallback.`,
            })
          }
          tokens={tokens}
        />

        {passengerTab === "ride" ? renderFareBuilder(false) : null}

        {passengerTab === "activity" ? (
          <SectionContainer
            title="Trips & Outbox Activity"
            badge={`${outbox.filter((o) => o.status !== "Synced").length} pending`}
            tokens={tokens}
          >
            {tripHistory.map((trp) => (
              <View
                key={trp.id}
                style={[
                  styles.listCard,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: tokens.borderHairline,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.listCardTitle, { color: tokens.textPrimary }]}
                >
                  {trp.id} · KES {trp.fareKes} ({trp.status})
                </Text>
                <Text
                  style={[styles.captionText, { color: tokens.textSecondary }]}
                >
                  {trp.routeLabel} · {trp.tier} · {trp.paymentMethod}
                </Text>
              </View>
            ))}
          </SectionContainer>
        ) : null}

        {passengerTab === "wallet" ? (
          <SectionContainer
            title="M-Pesa STK & Cash Settlement"
            badge={`State: ${paymentStatus}`}
            tokens={tokens}
          >
            <View style={styles.rowGap8}>
              {(["M-Pesa", "Cash"] as const).map((pm) => (
                <Pressable
                  key={pm}
                  accessibilityRole="button"
                  onPress={() => setPaymentMethod(pm)}
                  style={[
                    styles.chipButton,
                    styles.flex1,
                    {
                      backgroundColor:
                        paymentMethod === pm ? tokens.cyanSoft : tokens.bgScreen,
                      borderColor:
                        paymentMethod === pm ? tokens.cyan : tokens.borderInput,
                      borderWidth: tokens.borderWidth,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipButtonText,
                      { color: tokens.textPrimary },
                    ]}
                  >
                    {pm}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.rowGap8}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setPaymentStatus(
                    paymentMethod === "M-Pesa" ? "stk_pending" : "cash_recorded"
                  )
                }
                style={[
                  styles.primaryActionBtn,
                  styles.flex1,
                  { backgroundColor: tokens.crimson },
                ]}
              >
                <Text
                  style={[
                    styles.primaryActionBtnText,
                    { color: tokens.crimsonText },
                  ]}
                >
                  {paymentMethod === "M-Pesa"
                    ? `Send STK (KES ${quoteFareKes})`
                    : `Record Cash (KES ${quoteFareKes})`}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => setPaymentStatus("split_settled")}
                style={[
                  styles.secondaryActionBtn,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryActionBtnText,
                    { color: tokens.textPrimary },
                  ]}
                >
                  Reconcile Intent
                </Text>
              </Pressable>
            </View>

            <View style={styles.wrapRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPaymentStatus("escrow_locked")}
                style={[
                  styles.miniPillBtn,
                  {
                    borderColor: tokens.cyan,
                    backgroundColor: tokens.cyanSoft,
                  },
                ]}
              >
                <Text
                  style={[styles.miniPillText, { color: tokens.textPrimary }]}
                >
                  Lock Split-Escrow
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPaymentStatus("timeout_reversed")}
                style={[
                  styles.miniPillBtn,
                  {
                    borderColor: tokens.warning,
                    backgroundColor: tokens.warningSoft,
                  },
                ]}
              >
                <Text
                  style={[styles.miniPillText, { color: tokens.textPrimary }]}
                >
                  Simulate Timeout Reversal
                </Text>
              </Pressable>
            </View>
          </SectionContainer>
        ) : null}

        {passengerTab === "account" ? (
          <SectionContainer title="Passenger Profile & RBAC" tokens={tokens}>
            <Text style={[styles.bodySmall, { color: tokens.textPrimary }]}>
              Name: {session?.fullName} · Phone: {session?.phone}
            </Text>
            <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
              ID: {session?.idType} ({session?.idNumber}) · Address:{" "}
              {session?.address}
            </Text>
            <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
              Permissions: {session?.permissions.join(", ")}
            </Text>
          </SectionContainer>
        ) : null}

        {renderOutboxSection()}
      </ScrollView>

      <BottomTabBar<PassengerTab>
        activeKey={passengerTab}
        onSelect={setPassengerTab}
        tokens={tokens}
        items={[
          { key: "ride", label: "Ride", glyph: "◈" },
          { key: "activity", label: "Activity", glyph: "◷" },
          { key: "wallet", label: "Wallet", glyph: "◉" },
          { key: "account", label: "Account", glyph: "◎" },
        ]}
      />
    </View>
  );

  /* ---------------- Screen 5: Driver Hub ---------------- */
  const renderDriverHub = () => {
    const isPendingKyc =
      (session?.driverApprovalStatus ?? driverApprovalState) ===
      "pending_kyc";

    return (
      <View style={styles.flex1}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <TopBackHeader
            title="KONA Driver Hub"
            subtitle={`${session?.fullName ?? "Driver"} · Tier: ${
              session?.vehicleTier ?? driverTier
            }`}
            onBack={() => setView("gate")}
            rightBadge={driverOnline ? "ONLINE" : "OFFLINE"}
            onRightBadgePress={() => setDriverOnline((d) => !d)}
            tokens={tokens}
          />

          {isPendingKyc ? (
            <SectionContainer
              title="Driver Verification Gate (pending_kyc)"
              warningText="Account is pending_kyc. Dispatch acceptance and live trip execution are gated until Admin approval."
              tokens={tokens}
            >
              <Text style={[styles.bodySmall, { color: tokens.textPrimary }]}>
                Plate: {session?.plateNumber ?? plateNumber} · Licence:{" "}
                {session?.licenceNumber ?? licenceNumber}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setDriverApprovalState("approved");
                  setSession((prev) =>
                    prev ? { ...prev, driverApprovalStatus: "approved" } : prev
                  );
                }}
                style={[
                  styles.primaryActionBtn,
                  { backgroundColor: tokens.crimson },
                ]}
              >
                <Text
                  style={[
                    styles.primaryActionBtnText,
                    { color: tokens.crimsonText },
                  ]}
                >
                  Approve KYC (Preview Demo)
                </Text>
              </Pressable>
            </SectionContainer>
          ) : null}

          {driverTab === "dispatch" ? (
            <SectionContainer
              title="Incoming Corridor Dispatch"
              badge={`${currentDispatchOrder.orderId} · KES ${currentDispatchOrder.fareKes}`}
              errorText={driverFeedback}
              tokens={tokens}
            >
              <Text style={[styles.locLabel, { color: tokens.textPrimary }]}>
                {currentDispatchOrder.pickupLabel} →{" "}
                {currentDispatchOrder.destinationLabel}
              </Text>
              <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
                {currentDispatchOrder.tier} · {currentDispatchOrder.terrain} ·{" "}
                {currentDispatchOrder.mode} · {currentDispatchOrder.distanceKm}{" "}
                km (~{currentDispatchOrder.etaMin} min)
              </Text>

              <View style={styles.rowGap8}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    if (isPendingKyc) {
                      setDriverFeedback(
                        "Cannot accept dispatch while status is pending_kyc."
                      );
                      return;
                    }
                    setDriverFeedback(undefined);
                    setActiveTripStage("en_route_pickup");
                    setCueVersion((v) => v + 1);
                    if (isOffline) {
                      enqueueOutboxItem({
                        id: `ob-disp-${Date.now().toString().slice(-4)}`,
                        type: "TRIP_STAGE",
                        summary: `Accept ${currentDispatchOrder.orderId} (en_route_pickup)`,
                        status: "Queued — not yet sent",
                        createdAt: "Just now",
                        idempotencyKey: `idem-disp-${Date.now()
                          .toString()
                          .slice(-5)}`,
                        attempts: 0,
                      });
                    }
                  }}
                  style={[
                    styles.primaryActionBtn,
                    styles.flex1,
                    { backgroundColor: tokens.crimson },
                  ]}
                >
                  <Text
                    style={[
                      styles.primaryActionBtnText,
                      { color: tokens.crimsonText },
                    ]}
                  >
                    Accept Order
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setDriverFeedback(undefined);
                    setDispatchIdx((i) => i + 1);
                  }}
                  style={[
                    styles.secondaryActionBtn,
                    {
                      backgroundColor: tokens.bgScreen,
                      borderColor: tokens.borderInput,
                      borderWidth: tokens.borderWidth,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.secondaryActionBtnText,
                      { color: tokens.textPrimary },
                    ]}
                  >
                    Next Order
                  </Text>
                </Pressable>
              </View>
            </SectionContainer>
          ) : null}

          {driverTab === "trip" ? (
            <SectionContainer
              title="Active Trip Stage Execution"
              badge={`Stage: ${activeTripStage}`}
              errorText={driverFeedback}
              tokens={tokens}
            >
              <View style={styles.wrapRow}>
                {(
                  [
                    "assigned",
                    "en_route_pickup",
                    "in_trip",
                    "completed",
                  ] as const
                ).map((st) => (
                  <Pressable
                    key={st}
                    accessibilityRole="button"
                    onPress={() => {
                      if (isPendingKyc) {
                        setDriverFeedback(
                          "Trip execution is locked until KYC is approved."
                        );
                        return;
                      }
                      setDriverFeedback(undefined);
                      setActiveTripStage(st);
                      setCueVersion((v) => v + 1);
                    }}
                    style={[
                      styles.chipButton,
                      {
                        backgroundColor:
                          activeTripStage === st
                            ? tokens.cyanSoft
                            : tokens.bgScreen,
                        borderColor:
                          activeTripStage === st
                            ? tokens.cyan
                            : tokens.borderInput,
                        borderWidth: tokens.borderWidth,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipButtonText,
                        { color: tokens.textPrimary },
                      ]}
                    >
                      {st}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </SectionContainer>
          ) : null}

          {driverTab === "earnings" ? (
            <SectionContainer title="Driver Earnings & Float" tokens={tokens}>
              <Text style={[styles.locLabel, { color: tokens.textPrimary }]}>
                Today Settled: KES 1,480 · Split Escrow Ready
              </Text>
              <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
                Cash Commission Float: KES 120 · Terrain Readiness:{" "}
                {(session?.terrainReadiness ?? driverTerrains).join(", ")}
              </Text>
            </SectionContainer>
          ) : null}

          {driverTab === "profile" ? (
            <SectionContainer title="Driver Credentials" tokens={tokens}>
              <Text style={[styles.bodySmall, { color: tokens.textPrimary }]}>
                {session?.fullName} · {session?.phone} · KYC:{" "}
                {session?.driverApprovalStatus ?? driverApprovalState}
              </Text>
              <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
                Plate: {session?.plateNumber ?? plateNumber} · Chassis:{" "}
                {session?.chassisNumber ?? chassisNumber}
              </Text>
            </SectionContainer>
          ) : null}

          <VoiceNoteCard
            senderRole="driver"
            locale={locale}
            isOffline={isOffline}
            onQueueOutbox={enqueueOutboxItem}
            tokens={tokens}
          />

          {renderOutboxSection()}
        </ScrollView>

        <BottomTabBar<DriverTab>
          activeKey={driverTab}
          onSelect={setDriverTab}
          tokens={tokens}
          items={[
            { key: "dispatch", label: "Dispatch", glyph: "⚡" },
            { key: "trip", label: "Trip", glyph: "◈" },
            { key: "earnings", label: "Earnings", glyph: "◉" },
            { key: "profile", label: "Profile", glyph: "◎" },
          ]}
        />
      </View>
    );
  };

  /* ---------------- Screen 6: Admin 5-Tab Console ---------------- */
  const renderAdminConsole = () => (
    <View style={styles.flex1}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <TopBackHeader
          title="KONA Admin Ops Console"
          subtitle="Role: admin · ops_map, override_order, approve_driver"
          onBack={() => setView("gate")}
          rightBadge="ADMIN"
          tokens={tokens}
        />

        {pendingAdminConfirm ? (
          <SectionContainer
            title={`Confirm: ${pendingAdminConfirm.actionLabel}`}
            warningText={pendingAdminConfirm.detail}
            tokens={tokens}
          >
            <View style={styles.rowGap8}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  pendingAdminConfirm.onConfirm();
                  setPendingAdminConfirm(null);
                }}
                style={[
                  styles.primaryActionBtn,
                  styles.flex1,
                  { backgroundColor: tokens.crimson },
                ]}
              >
                <Text
                  style={[
                    styles.primaryActionBtnText,
                    { color: tokens.crimsonText },
                  ]}
                >
                  Confirm Action
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPendingAdminConfirm(null)}
                style={[
                  styles.secondaryActionBtn,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryActionBtnText,
                    { color: tokens.textPrimary },
                  ]}
                >
                  Cancel
                </Text>
              </Pressable>
            </View>
          </SectionContainer>
        ) : null}

        {adminTab === "map" ? (
          <SectionContainer
            title="Live Corridor & Fleet Ops Map"
            badge="Kakuma & Nairobi"
            tokens={tokens}
          >
            <View
              style={[
                styles.mapBox,
                {
                  backgroundColor: tokens.mapCanvas,
                  borderColor: tokens.borderHairline,
                },
              ]}
            >
              <Text style={[styles.locLabel, { color: tokens.textPrimary }]}>
                Active Drivers: 14 · Emergency Queue: 1
              </Text>
              <Text style={[styles.captionText, { color: tokens.textSecondary }]}>
                {"Corridors: Kakuma 3 -> Town · Kalobeyei Link · KNH Gate A"}
              </Text>
            </View>
          </SectionContainer>
        ) : null}

        {adminTab === "orders" ? (
          <SectionContainer
            title="Orders & Dispatch Override"
            badge="Guarded"
            tokens={tokens}
          >
            {DRIVER_DISPATCH_QUEUE.map((ord) => (
              <View
                key={ord.orderId}
                style={[
                  styles.listCard,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: tokens.borderHairline,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.listCardTitle, { color: tokens.textPrimary }]}
                >
                  {ord.orderId} · {ord.tier} · KES {ord.fareKes}
                </Text>
                <Text
                  style={[styles.captionText, { color: tokens.textSecondary }]}
                >
                  {`${ord.pickupLabel} -> ${ord.destinationLabel}`}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    setPendingAdminConfirm({
                      actionLabel: `Override ${ord.orderId}`,
                      detail: `Reassign ${ord.orderId} (${ord.tier}, KES ${ord.fareKes}) and write audit entry?`,
                      onConfirm: () =>
                        appendAudit("OVERRIDE_ORDER_DISPATCH", ord.orderId),
                    })
                  }
                  style={[
                    styles.smallOutlineBtn,
                    {
                      borderColor: tokens.crimson,
                      borderWidth: tokens.borderWidth,
                      backgroundColor: tokens.bgScreen,
                      marginTop: 6,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.smallOutlineBtnText,
                      { color: tokens.crimson },
                    ]}
                  >
                    Override Dispatch
                  </Text>
                </Pressable>
              </View>
            ))}
          </SectionContainer>
        ) : null}

        {adminTab === "drivers" ? (
          <SectionContainer
            title="Driver KYC & Approval"
            badge={`${adminDrivers.length} drivers`}
            tokens={tokens}
          >
            {adminDrivers.map((drv) => (
              <View
                key={drv.driverId}
                style={[
                  styles.listCard,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: tokens.borderHairline,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.listCardTitle, { color: tokens.textPrimary }]}
                >
                  {drv.name} ({drv.driverId}) · {drv.status}
                </Text>
                <Text
                  style={[styles.captionText, { color: tokens.textSecondary }]}
                >
                  {drv.tier} · Plate {drv.plate} · Lic {drv.licence}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    setPendingAdminConfirm({
                      actionLabel: `Approve ${drv.driverId}`,
                      detail: `Approve KYC credentials for ${drv.name} (${drv.plate})?`,
                      onConfirm: () => {
                        setAdminDrivers((prev) =>
                          prev.map((d) =>
                            d.driverId === drv.driverId
                              ? { ...d, status: "approved" }
                              : d
                          )
                        );
                        appendAudit("APPROVE_DRIVER_KYC", drv.driverId);
                      },
                    })
                  }
                  style={[
                    styles.smallSolidBtn,
                    { backgroundColor: tokens.crimson, marginTop: 6 },
                  ]}
                >
                  <Text style={styles.smallSolidBtnText}>Approve KYC</Text>
                </Pressable>
              </View>
            ))}
          </SectionContainer>
        ) : null}

        {adminTab === "zones" ? (
          <SectionContainer title="Zone Tariffs & Terrain Rules" tokens={tokens}>
            {adminZones.map((zn) => (
              <View
                key={zn.zoneId}
                style={[
                  styles.listCard,
                  {
                    backgroundColor: tokens.bgScreen,
                    borderColor: tokens.borderHairline,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[styles.listCardTitle, { color: tokens.textPrimary }]}
                >
                  {zn.name} · Base KES {zn.baseFareKes}
                </Text>
                <Text
                  style={[styles.captionText, { color: tokens.textSecondary }]}
                >
                  {zn.terrainMultiplier} · Emergency +KES{" "}
                  {zn.emergencySurchargeKes}
                </Text>
              </View>
            ))}
          </SectionContainer>
        ) : null}

        {adminTab === "system" ? (
          <SectionContainer title="System Health & Audit Log" tokens={tokens}>
            {auditLogs.map((log) => (
              <Text
                key={log.id}
                style={[styles.monoText, { color: tokens.textSecondary }]}
              >
                {`[${log.timestamp}] ${log.actorId} -> ${log.action} (${log.targetId})`}
              </Text>
            ))}
          </SectionContainer>
        ) : null}
      </ScrollView>

      <BottomTabBar<AdminTab>
        activeKey={adminTab}
        onSelect={setAdminTab}
        tokens={tokens}
        items={[
          { key: "map", label: "Map", glyph: "◈" },
          { key: "orders", label: "Orders", glyph: "☰" },
          { key: "drivers", label: "Drivers", glyph: "◎" },
          { key: "zones", label: "Zones", glyph: "⊞" },
          { key: "system", label: "System", glyph: "⚙" },
        ]}
      />
    </View>
  );

  /* ---------------- Persistent FIFO Outbox Section ---------------- */
  const renderOutboxSection = () => (
    <SectionContainer
      title="FIFO Outbox Queue (Idempotent)"
      badge={
        sessionExpiredModalOpen
          ? "Paused · 401"
          : `${outbox.filter((o) => o.status !== "Synced").length} pending`
      }
      tokens={tokens}
    >
      <View style={styles.rowGap8}>
        <Pressable
          accessibilityRole="button"
          onPress={handleFlushOutbox}
          style={[
            styles.primaryActionBtn,
            styles.flex1,
            { backgroundColor: tokens.crimson },
          ]}
        >
          <Text
            style={[
              styles.primaryActionBtnText,
              { color: tokens.crimsonText },
            ]}
          >
            {sessionExpiredModalOpen
              ? "Outbox Paused (401)"
              : "Retry Sync / Flush FIFO"}
          </Text>
        </Pressable>
      </View>

      {outbox.map((item) => (
        <View
          key={item.id}
          style={[
            styles.outboxRowCard,
            {
              backgroundColor: tokens.bgScreen,
              borderColor: tokens.borderHairline,
              borderWidth: tokens.borderWidth,
            },
          ]}
        >
          <View style={styles.flex1MinZero}>
            <Text
              style={[styles.listCardTitle, { color: tokens.textPrimary }]}
            >
              {item.status}
            </Text>
            <Text
              style={[styles.captionText, { color: tokens.textSecondary }]}
            >
              {item.summary} · Key: {item.idempotencyKey}
            </Text>
          </View>
          {item.status === "Failed — tap retry" ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => handleRetrySingleOutbox(item.id)}
              style={[
                styles.smallOutlineBtn,
                {
                  borderColor: tokens.crimson,
                  borderWidth: tokens.borderWidth,
                  backgroundColor: tokens.bgScreen,
                },
              ]}
            >
              <Text
                style={[styles.smallOutlineBtnText, { color: tokens.crimson }]}
              >
                Retry
              </Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </SectionContainer>
  );

  return (
    <SafeAreaView style={styles.outerStage}>
      {renderSimulationToolbar()}

      <View
        style={[
          styles.phoneFrame,
          {
            backgroundColor: tokens.bgScreen,
            borderColor:
              themeMode === "high-contrast" ? "#FFFFFF" : "#1F2937",
          },
        ]}
      >
        {view === "gate" ? renderEntryGate() : null}
        {view === "signup" ? renderSignup() : null}
        {view === "guest_quote" ? renderGuestQuote() : null}
        {view === "passenger_hub" ? renderPassengerHub() : null}
        {view === "driver_hub" ? renderDriverHub() : null}
        {view === "admin_console" ? renderAdminConsole() : null}
      </View>

      {/* Non-Destructive 401 Session Expired Modal */}
      <Modal
        visible={sessionExpiredModalOpen}
        transparent
        animationType={reduceMotion ? "none" : "slide"}
        onRequestClose={() => setSessionExpiredModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: tokens.bgScreen,
                borderColor: tokens.warning,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: tokens.textPrimary }]}>
              401 · Session Expired (Outbox Preserved)
            </Text>
            <Text
              style={[styles.bodySmall, { color: tokens.textSecondary }]}
            >
              Access token expired. Your {outbox.length} queued FIFO outbox
              items are preserved safely without data loss. Re-authenticate to
              resume sync.
            </Text>
            <View style={styles.rowGap8}>
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  if (runtime) {
                    try {
                      await runtime.sessionManager.renewSession();
                      await runtime.offlineStore.process();
                      setSessionExpiredModalOpen(false);
                      setSession((prev) =>
                        prev ? { ...prev, cachedAt: "Refreshed just now" } : prev
                      );
                      return;
                    } catch (error) {
                      setProtocolError({
                        code: "503",
                        title: "Session renewal failed",
                        detail:
                          error instanceof Error
                            ? error.message
                            : "Please re-authenticate before retrying.",
                      });
                      return;
                    }
                  }
                  setSessionExpiredModalOpen(false);
                  setSession((prev) =>
                    prev ? { ...prev, cachedAt: "Refreshed just now" } : prev
                  );
                }}
                style={[
                  styles.primaryActionBtn,
                  styles.flex1,
                  { backgroundColor: tokens.crimson },
                ]}
              >
                <Text
                  style={[
                    styles.primaryActionBtnText,
                    { color: tokens.crimsonText },
                  ]}
                >
                  Renew Session & Resume
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setSessionExpiredModalOpen(false);
                  setView("gate");
                }}
                style={[
                  styles.secondaryActionBtn,
                  {
                    backgroundColor: tokens.bgSurface,
                    borderColor: tokens.borderInput,
                    borderWidth: tokens.borderWidth,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryActionBtnText,
                    { color: tokens.textPrimary },
                  ]}
                >
                  Entry Gate
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

/* ============================================================================
 * 6. REACT NATIVE STYLESHEET (>= 44px / >= 48px TOUCH TARGETS)
 * ============================================================================ */

const styles = StyleSheet.create({
  outerStage: {
    flex: 1,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  simToolbarCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#05070C",
    borderRadius: 14,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#1E293B",
  },
  simTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  simBrandPill: {
    backgroundColor: "#BE123C",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  simBrandPillText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  simTitleLabel: {
    color: "#F8FAFC",
    fontSize: 12.5,
    fontWeight: "700",
  },
  simChipScroll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  simChip: {
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
  },
  simChipDark: {
    backgroundColor: "#18181B",
    borderColor: "#27272A",
  },
  simChipCrimsonActive: {
    backgroundColor: "#BE123C",
    borderColor: "#BE123C",
  },
  simChipCyanActive: {
    backgroundColor: "#0891B2",
    borderColor: "#22D3EE",
  },
  simChipAmberActive: {
    backgroundColor: "#B45309",
    borderColor: "#F59E0B",
  },
  simChipErrorSoft: {
    backgroundColor: "#3B070C",
    borderColor: "#7F1D1D",
  },
  simChipAdminOutline: {
    backgroundColor: "#083344",
    borderColor: "#22D3EE",
  },
  simChip401Outline: {
    backgroundColor: "#291D08",
    borderColor: "#F59E0B",
  },
  simChipText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
  phoneFrame: {
    width: "100%",
    maxWidth: 390,
    flex: 1,
    maxHeight: 844,
    borderRadius: 28,
    overflow: "hidden",
    borderWidth: 3,
  },
  scrollContent: {
    padding: 12,
    gap: 12,
    paddingBottom: 24,
  },
  flex1: {
    flex: 1,
  },
  flex1MinZero: {
    flex: 1,
    minWidth: 0,
  },
  topHeader: {
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  backButtonText: {
    fontSize: 20,
    fontWeight: "700",
  },
  brandSquare: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  brandSquareText: {
    fontSize: 19,
    fontWeight: "800",
  },
  headerTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
  },
  headerSubtitle: {
    fontSize: 11.5,
    marginTop: 1,
  },
  rightBadgeButton: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  rightBadgeText: {
    fontSize: 11,
    fontWeight: "800",
  },
  headerSpacer: {
    width: 44,
  },
  sectionContainer: {
    borderRadius: 16,
    padding: 13,
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  sectionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  sectionBadgeText: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  protocolAlertBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    gap: 6,
  },
  protocolAlertTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  protocolAlertTitle: {
    fontSize: 12,
    fontWeight: "800",
    flex: 1,
  },
  protocolAlertDetail: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  dismissBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  dismissBtnText: {
    fontSize: 10.5,
    fontWeight: "800",
  },
  inlineErrorBox: {
    padding: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  inlineErrorText: {
    fontSize: 12,
    fontWeight: "600",
  },
  inlineWarningBox: {
    padding: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  inlineWarningText: {
    fontSize: 12,
    fontWeight: "500",
  },
  bottomTabBar: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingBottom: 6,
  },
  bottomTabButton: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  bottomTabGlyph: {
    fontSize: 16,
    fontWeight: "700",
  },
  bottomTabLabel: {
    fontSize: 11,
  },
  bottomTabIndicator: {
    width: 18,
    height: 3,
    borderRadius: 999,
    marginTop: 1,
  },
  rowBetweenCenter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  rowBetweenWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  rowGap8: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  rowGap6: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  roleChoiceCard: {
    borderRadius: 12,
    padding: 12,
    minHeight: 64,
    justifyContent: "center",
    gap: 3,
  },
  roleChoiceTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  roleChoiceSub: {
    fontSize: 11.5,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  textInputBox: {
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13.5,
  },
  primaryActionBtn: {
    minHeight: 48,
    borderRadius: 10,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryActionBtnText: {
    fontSize: 13,
    fontWeight: "700",
  },
  secondaryActionBtn: {
    minHeight: 48,
    borderRadius: 10,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryActionBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  locLabel: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  locCoords: {
    fontSize: 10.5,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
    marginTop: 2,
  },
  micCircleBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  micCircleText: {
    fontSize: 11,
    fontWeight: "800",
  },
  chipButton: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  chipButtonText: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  verifyGateBox: {
    padding: 11,
    borderRadius: 12,
    borderWidth: 2,
    gap: 8,
  },
  verifyGateEyebrow: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  verifyGateQuote: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  blockChip: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  blockChipText: {
    fontSize: 12,
    fontWeight: "600",
  },
  ttsSummaryText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: "500",
  },
  compactCueBox: {
    padding: 9,
    borderRadius: 10,
    gap: 3,
  },
  monoText: {
    fontSize: 10.5,
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
  },
  monoInline: {
    fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
    fontSize: 11.5,
  },
  captionText: {
    fontSize: 11,
  },
  bodySmall: {
    fontSize: 12,
    lineHeight: 17,
  },
  smallOutlineBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  smallOutlineBtnText: {
    fontSize: 12,
    fontWeight: "600",
  },
  smallSolidBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  smallSolidBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  consentBox: {
    padding: 10,
    borderRadius: 10,
    gap: 8,
  },
  miniPillBtn: {
    minHeight: 44,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  miniPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  noteItemCard: {
    padding: 10,
    borderRadius: 12,
    gap: 6,
  },
  noteHeaderText: {
    fontSize: 11,
    fontWeight: "700",
  },
  noteReceiptText: {
    fontSize: 11,
    fontWeight: "700",
  },
  noteTranscript: {
    fontSize: 13,
    fontWeight: "600",
  },
  manualInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 12.5,
  },
  mapBox: {
    minHeight: 110,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    justifyContent: "center",
    gap: 4,
  },
  mapPinLabel: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  listCard: {
    padding: 10,
    borderRadius: 10,
    gap: 4,
  },
  listCardTitle: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  outboxRowCard: {
    padding: 10,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    justifyContent: "flex-end",
    padding: 12,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 2,
    padding: 16,
    gap: 10,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: "800",
  },
});

export default KonaAppPreview;