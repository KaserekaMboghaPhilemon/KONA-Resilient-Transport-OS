import base45 from 'base45';
import { BLE_HOMING_THRESHOLD_METERS } from './DistanceEtaService';

export const PICKUP_ANCHOR_H3_RESOLUTIONS = [12, 13] as const;
export const PICKUP_ANCHOR_HIGH_ACCURACY_METERS = 15;
export const PICKUP_ANCHOR_MAX_USABLE_ACCURACY_METERS = 50;

export const BLE_HOMING_GATE_METERS = BLE_HOMING_THRESHOLD_METERS;
export const BLE_SCAN_ACTIVE_DURATION_MS = 3_000;
export const BLE_SCAN_PAUSE_INTERVAL_MS = 7_000;
export const BLE_SCAN_MAX_CYCLES = 6;
export const BLE_SCAN_MAX_TOTAL_DURATION_MS =
  BLE_SCAN_MAX_CYCLES * BLE_SCAN_ACTIVE_DURATION_MS +
  (BLE_SCAN_MAX_CYCLES - 1) * BLE_SCAN_PAUSE_INTERVAL_MS;
export const BLE_LOW_BATTERY_CUTOFF_PERCENT = 15;

const BLE_RSSI_15M_THRESHOLD = -82;
const BLE_RSSI_5M_THRESHOLD = -65;
const BLE_RSSI_2M_THRESHOLD = -50;
const MAX_COMPACT_CUE_FIELD_LENGTH = 40;
const MAX_VOICE_CUE_CODE_LENGTH = 16;

export type PickupAnchorResolution = (typeof PICKUP_ANCHOR_H3_RESOLUTIONS)[number];
export type BleProximityBand = 'out_of_range' | '~15m' | '~5m' | '<2m';

export interface PickupAnchor {
  cell: string;
  resolution: number;
}

export type UnmappedPickupStatus =
  | 'gps_high_accuracy'
  | 'gps_limited_accuracy'
  | 'gps_accuracy_unknown'
  | 'h3_anchor_fallback'
  | 'landmark_required';

export interface UnmappedPickupGuidance {
  status: UnmappedPickupStatus;
  guidance: string;
  accuracy_meters: number | null;
  pickup_anchor_h3_cell: string | null;
  pickup_anchor_h3_res: PickupAnchorResolution | null;
}

export interface BleScanPolicyInput {
  ble_homing_active: boolean;
  pickup_distance_meters: number | null;
  battery_percent?: number;
}

export interface BleScanPolicy {
  enabled: boolean;
  disabled_reason:
    | 'homing_inactive'
    | 'outside_homing_range'
    | 'battery_unknown'
    | 'low_battery'
    | null;
  active_scan_duration_ms: number;
  pause_interval_ms: number;
  max_scan_cycles: number;
  max_total_duration_ms: number;
  duty_cycle_percent: number;
}

export interface BleRssiScanner {
  scan(signal: AbortSignal): Promise<number | null>;
  stop(): void | Promise<void>;
}

export interface BleHomingScanResult {
  policy: BleScanPolicy;
  cycles_run: number;
  timed_out: boolean;
  proximity_band: BleProximityBand;
}

export interface PickupCueInput {
  pickup_landmark?: string | null;
  voice_cue_code?: string | null;
  voice_cue_text?: string | null;
}

export interface FormattedPickupCues {
  app: {
    pickup_landmark: string | null;
    voice_cue_code: string | null;
    voice_cue_text: string | null;
  };
  sms: string;
  base45: string;
  ussd: string;
}

export function isValidPickupAnchor(
  cell: unknown,
  resolution: unknown,
): cell is string {
  if (
    typeof cell !== 'string' ||
    !/^8[0-9a-f]{14}$/i.test(cell) ||
    (resolution !== 12 && resolution !== 13)
  ) {
    return false;
  }

  return Number.parseInt(cell.charAt(1), 16) === resolution;
}

export function validatePickupAnchor(anchor: PickupAnchor): asserts anchor is PickupAnchor & {
  resolution: PickupAnchorResolution;
} {
  if (!isValidPickupAnchor(anchor.cell, anchor.resolution)) {
    throw new TypeError('Pickup anchor must be a valid H3 index at resolution 12 or 13.');
  }
}

export function getUnmappedPickupGuidance(input: {
  has_coordinates: boolean;
  accuracy_meters?: number | null;
  pickup_anchor?: PickupAnchor | null;
}): UnmappedPickupGuidance {
  const anchorIsValid =
    input.pickup_anchor != null &&
    isValidPickupAnchor(input.pickup_anchor.cell, input.pickup_anchor.resolution);
  const anchorCell = anchorIsValid ? input.pickup_anchor!.cell : null;
  const anchorResolution = anchorIsValid
    ? (input.pickup_anchor!.resolution as PickupAnchorResolution)
    : null;
  const accuracy =
    typeof input.accuracy_meters === 'number' &&
    Number.isFinite(input.accuracy_meters) &&
    input.accuracy_meters >= 0
      ? input.accuracy_meters
      : null;

  if (!input.has_coordinates) {
    return {
      status: anchorIsValid ? 'h3_anchor_fallback' : 'landmark_required',
      guidance: anchorIsValid
        ? 'GPS unavailable; use the pickup grid anchor and confirm a landmark.'
        : 'GPS unavailable; share a landmark or select a pickup point.',
      accuracy_meters: accuracy,
      pickup_anchor_h3_cell: anchorCell,
      pickup_anchor_h3_res: anchorResolution,
    };
  }

  if (accuracy === null) {
    return {
      status: 'gps_accuracy_unknown',
      guidance: 'GPS accuracy unknown; confirm the pickup with a landmark.',
      accuracy_meters: null,
      pickup_anchor_h3_cell: anchorCell,
      pickup_anchor_h3_res: anchorResolution,
    };
  }

  if (accuracy <= PICKUP_ANCHOR_HIGH_ACCURACY_METERS) {
    return {
      status: 'gps_high_accuracy',
      guidance: 'GPS pickup anchor is suitable for last-meter homing.',
      accuracy_meters: accuracy,
      pickup_anchor_h3_cell: anchorCell,
      pickup_anchor_h3_res: anchorResolution,
    };
  }

  if (accuracy <= PICKUP_ANCHOR_MAX_USABLE_ACCURACY_METERS) {
    return {
      status: 'gps_limited_accuracy',
      guidance: 'GPS pickup is approximate; confirm a nearby landmark.',
      accuracy_meters: accuracy,
      pickup_anchor_h3_cell: anchorCell,
      pickup_anchor_h3_res: anchorResolution,
    };
  }

  return {
    status: anchorIsValid ? 'h3_anchor_fallback' : 'landmark_required',
    guidance: anchorIsValid
      ? 'GPS accuracy is poor; use the pickup grid anchor and confirm a landmark.'
      : 'GPS accuracy is poor; share a landmark or select a pickup point.',
    accuracy_meters: accuracy,
    pickup_anchor_h3_cell: anchorCell,
    pickup_anchor_h3_res: anchorResolution,
  };
}

export function classifyBleRssi(rssi: number): BleProximityBand {
  if (!Number.isFinite(rssi) || rssi < -127 || rssi > 0) {
    throw new RangeError('BLE RSSI must be a finite value between -127 and 0 dBm.');
  }
  if (rssi >= BLE_RSSI_2M_THRESHOLD) return '<2m';
  if (rssi >= BLE_RSSI_5M_THRESHOLD) return '~5m';
  if (rssi >= BLE_RSSI_15M_THRESHOLD) return '~15m';
  return 'out_of_range';
}

export function getBleScanPolicy(input: BleScanPolicyInput): BleScanPolicy {
  if (
    input.pickup_distance_meters !== null &&
    (!Number.isFinite(input.pickup_distance_meters) || input.pickup_distance_meters < 0)
  ) {
    throw new RangeError('pickup_distance_meters must be null or a non-negative finite number.');
  }
  if (
    input.battery_percent !== undefined &&
    (!Number.isFinite(input.battery_percent) ||
      input.battery_percent < 0 ||
      input.battery_percent > 100)
  ) {
    throw new RangeError('battery_percent must be between 0 and 100.');
  }

  const disabledReason: BleScanPolicy['disabled_reason'] = !input.ble_homing_active
    ? 'homing_inactive'
    : input.pickup_distance_meters === null ||
        input.pickup_distance_meters >= BLE_HOMING_GATE_METERS
      ? 'outside_homing_range'
      : input.battery_percent === undefined
        ? 'battery_unknown'
        : input.battery_percent < BLE_LOW_BATTERY_CUTOFF_PERCENT
          ? 'low_battery'
          : null;

  return {
    enabled: disabledReason === null,
    disabled_reason: disabledReason,
    active_scan_duration_ms: BLE_SCAN_ACTIVE_DURATION_MS,
    pause_interval_ms: BLE_SCAN_PAUSE_INTERVAL_MS,
    max_scan_cycles: BLE_SCAN_MAX_CYCLES,
    max_total_duration_ms: BLE_SCAN_MAX_TOTAL_DURATION_MS,
    duty_cycle_percent:
      (BLE_SCAN_ACTIVE_DURATION_MS /
        (BLE_SCAN_ACTIVE_DURATION_MS + BLE_SCAN_PAUSE_INTERVAL_MS)) *
      100,
  };
}

export async function runBoundedBleHomingScan(
  input: BleScanPolicyInput,
  scanner: BleRssiScanner,
): Promise<BleHomingScanResult> {
  const policy = getBleScanPolicy(input);
  let cyclesRun = 0;
  let timedOut = false;
  let proximityBand: BleProximityBand = 'out_of_range';

  if (!policy.enabled) {
    return {
      policy,
      cycles_run: cyclesRun,
      timed_out: timedOut,
      proximity_band: proximityBand,
    };
  }

  for (let cycle = 0; cycle < policy.max_scan_cycles; cycle += 1) {
    const controller = new AbortController();
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeoutResult = new Promise<{ timed_out: true; rssi: null }>((resolve) => {
      timeoutHandle = setTimeout(() => {
        controller.abort();
        resolve({ timed_out: true, rssi: null });
      }, policy.active_scan_duration_ms);
    });

    let outcome: { timed_out: boolean; rssi: number | null };
    try {
      const scanResult = scanner.scan(controller.signal).then(
        (rssi) => ({ timed_out: false, rssi }),
        (error: unknown) => {
          if (controller.signal.aborted) {
            return { timed_out: true, rssi: null };
          }
          throw error;
        },
      );
      outcome = await Promise.race([scanResult, timeoutResult]);
    } finally {
      if (timeoutHandle !== null) clearTimeout(timeoutHandle);
      await scanner.stop();
    }

    cyclesRun += 1;
    timedOut ||= outcome.timed_out;
    if (outcome.rssi !== null) {
      proximityBand = classifyBleRssi(outcome.rssi);
      if (proximityBand === '<2m') break;
    }
    if (outcome.timed_out) break;
    if (cycle + 1 < policy.max_scan_cycles) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, policy.pause_interval_ms);
      });
    }
  }

  return {
    policy,
    cycles_run: cyclesRun,
    timed_out: timedOut,
    proximity_band: proximityBand,
  };
}

function compactField(value: string | null | undefined, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized.length === 0 ? null : normalized.slice(0, maxLength);
}

export function formatPickupCues(input: PickupCueInput): FormattedPickupCues {
  const landmark = compactField(input.pickup_landmark, MAX_COMPACT_CUE_FIELD_LENGTH);
  const voiceCode = compactField(input.voice_cue_code, MAX_VOICE_CUE_CODE_LENGTH);
  const voiceText = compactField(input.voice_cue_text, MAX_COMPACT_CUE_FIELD_LENGTH);
  const voice = voiceCode ?? voiceText;
  const sms = [
    landmark ? `L:${landmark}` : null,
    voice ? `V:${voice}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' ');
  const ussd = [
    landmark ? `LANDMARK ${landmark}` : null,
    voice ? `CUE ${voice}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' | ');

  return {
    app: {
      pickup_landmark: landmark,
      voice_cue_code: voiceCode,
      voice_cue_text: voiceText,
    },
    sms,
    base45: sms ? base45.encode(Buffer.from(sms, 'utf8')) : '',
    ussd,
  };
}
