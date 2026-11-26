import base45 from 'base45';

export const VEHICLE_TIERS = [
  'Boda-Boda',
  'Small Car-Taxi',
  'Minibus/Bus',
  'Cargo-Lorry',
] as const;

export type VehicleTier = (typeof VEHICLE_TIERS)[number];

export const TERRAIN_TYPES = ['Paved', 'Gravel', 'Mud Track'] as const;

export type TerrainType = (typeof TERRAIN_TYPES)[number];

export const VEHICLE_NORMAL_SPEED_KMH: Readonly<Record<VehicleTier, number>> = Object.freeze({
  'Boda-Boda': 25,
  'Small Car-Taxi': 30,
  'Minibus/Bus': 30,
  'Cargo-Lorry': 22,
});

export const TERRAIN_SPEED_FACTORS: Readonly<Record<TerrainType, number>> = Object.freeze({
  Paved: 1,
  Gravel: 0.75,
  'Mud Track': 0.45,
});

export const DEFAULT_PREP_BUFFER_MINUTES = 3;
export const DEFAULT_MAX_LOCATION_AGE_MS = 60_000;
export const BLE_HOMING_THRESHOLD_METERS = 50;

const EARTH_RADIUS_METERS = 6_371_000;
const METERS_PER_SECOND_PER_KMH = 1 / 3.6;

export interface LocationSnapshot {
  latitude?: number | null;
  longitude?: number | null;
  timestamp?: number | null;
  h3_cell?: string | null;
}

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface VehicleDriver {
  driver_id: string;
  vehicle_tier?: string | null;
}

export interface VehicleMatchedDispatchOffer {
  driver_id: string;
  payload: Record<string, unknown> & {
    trip_distance_meters: number | null;
    estimated_vehicle_tier: VehicleTier;
    estimated_trip_eta_seconds: number | null;
    distance_estimate_is_stale: boolean;
  };
}

export interface PreAcceptanceEstimate {
  vehicle_tier: VehicleTier;
  terrain_type: TerrainType;
  terrain_factor: number;
  trip_distance_meters: number | null;
  estimated_trip_eta_seconds: number | null;
  is_stale: boolean;
}

export interface PickupEtaEstimate {
  vehicle_tier: VehicleTier;
  terrain_type: TerrainType;
  terrain_factor: number;
  pickup_distance_meters: number | null;
  pickup_eta_seconds: number | null;
  is_stale: boolean;
  ble_homing_active: boolean;
}

export interface PreAcceptanceEstimateInput {
  pickup: LocationSnapshot;
  destination: LocationSnapshot;
  vehicle_tier: VehicleTier;
  terrain_type: TerrainType;
  terrain_factor?: number;
  now?: number;
  max_location_age_ms?: number;
}

export interface PickupEtaInput {
  driver_location: LocationSnapshot;
  client_location: LocationSnapshot;
  vehicle_tier: VehicleTier;
  terrain_type: TerrainType;
  terrain_factor?: number;
  now?: number;
  max_location_age_ms?: number;
  prep_buffer_minutes?: number;
}

export function isVehicleTier(value: unknown): value is VehicleTier {
  return typeof value === 'string' && VEHICLE_TIERS.includes(value as VehicleTier);
}

export function isTerrainType(value: unknown): value is TerrainType {
  return typeof value === 'string' && TERRAIN_TYPES.includes(value as TerrainType);
}

function isCoordinate(location: LocationSnapshot): location is LocationSnapshot & Coordinate {
  return (
    typeof location.latitude === 'number' &&
    Number.isFinite(location.latitude) &&
    location.latitude >= -90 &&
    location.latitude <= 90 &&
    typeof location.longitude === 'number' &&
    Number.isFinite(location.longitude) &&
    location.longitude >= -180 &&
    location.longitude <= 180
  );
}

function validateTimeOptions(now: number, maxLocationAgeMs: number): void {
  if (!Number.isFinite(now)) {
    throw new TypeError('now must be a finite epoch timestamp in milliseconds.');
  }
  if (!Number.isFinite(maxLocationAgeMs) || maxLocationAgeMs <= 0) {
    throw new RangeError('max_location_age_ms must be a positive finite number.');
  }
}

function validateTerrainFactor(terrainFactor: number): void {
  if (!Number.isFinite(terrainFactor) || terrainFactor <= 0) {
    throw new RangeError('terrain_factor must be a positive finite number.');
  }
}

function getLocationStaleness(
  location: LocationSnapshot,
  now: number,
  maxLocationAgeMs: number,
  requireTimestamp: boolean,
): 'missing_coordinates' | 'stale_location' | null {
  if (!isCoordinate(location)) {
    return 'missing_coordinates';
  }

  if (location.timestamp === undefined || location.timestamp === null) {
    return requireTimestamp ? 'stale_location' : null;
  }
  if (
    !Number.isFinite(location.timestamp) ||
    now - location.timestamp < 0 ||
    now - location.timestamp > maxLocationAgeMs
  ) {
    return 'stale_location';
  }
  return null;
}

function haversineDistanceMeters(from: Coordinate, to: Coordinate): number {
  const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);

  const rawA =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const a = Math.min(1, Math.max(0, rawA));
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calculateTravelSeconds(
  distanceMeters: number,
  vehicleTier: VehicleTier,
  terrainType: TerrainType,
  terrainFactor = TERRAIN_SPEED_FACTORS[terrainType],
  prepBufferMinutes = 0,
): number {
  validateTerrainFactor(terrainFactor);
  if (!Number.isFinite(prepBufferMinutes) || prepBufferMinutes < 0) {
    throw new RangeError('prep_buffer_minutes must be a non-negative finite number.');
  }

  const adjustedSpeedMetersPerSecond =
    VEHICLE_NORMAL_SPEED_KMH[vehicleTier] *
    terrainFactor *
    METERS_PER_SECOND_PER_KMH;
  const prepBufferSeconds =
    distanceMeters < BLE_HOMING_THRESHOLD_METERS ? 0 : prepBufferMinutes * 60;

  return Math.ceil(distanceMeters / adjustedSpeedMetersPerSecond + prepBufferSeconds);
}

export function filterEligibleDriversByVehicleTier<T extends VehicleDriver>(
  drivers: readonly T[],
  requestedVehicleTier: VehicleTier,
): T[] {
  return drivers.filter((driver) => driver.vehicle_tier === requestedVehicleTier);
}

export function buildVehicleMatchedDispatchOffers(
  input: PreAcceptanceEstimateInput & {
    eligible_drivers: readonly VehicleDriver[];
    offer_payload?: Record<string, unknown>;
  },
): VehicleMatchedDispatchOffer[] {
  const estimate = calculatePreAcceptanceEstimate(input);
  return filterEligibleDriversByVehicleTier(
    input.eligible_drivers,
    input.vehicle_tier,
  ).map((driver) => ({
    driver_id: driver.driver_id,
    payload: {
      ...input.offer_payload,
      trip_distance_meters: estimate.trip_distance_meters,
      estimated_vehicle_tier: estimate.vehicle_tier,
      estimated_trip_eta_seconds: estimate.estimated_trip_eta_seconds,
      distance_estimate_is_stale: estimate.is_stale,
    },
  }));
}

export function calculatePreAcceptanceEstimate(
  input: PreAcceptanceEstimateInput,
): PreAcceptanceEstimate {
  const now = input.now ?? Date.now();
  const maxLocationAgeMs = input.max_location_age_ms ?? DEFAULT_MAX_LOCATION_AGE_MS;
  const terrainFactor = input.terrain_factor ?? TERRAIN_SPEED_FACTORS[input.terrain_type];
  validateTimeOptions(now, maxLocationAgeMs);
  validateTerrainFactor(terrainFactor);

  const isStale =
    getLocationStaleness(input.pickup, now, maxLocationAgeMs, false) !== null ||
    getLocationStaleness(input.destination, now, maxLocationAgeMs, false) !== null;

  if (isStale || !isCoordinate(input.pickup) || !isCoordinate(input.destination)) {
    return {
      vehicle_tier: input.vehicle_tier,
      terrain_type: input.terrain_type,
      terrain_factor: terrainFactor,
      trip_distance_meters: null,
      estimated_trip_eta_seconds: null,
      is_stale: true,
    };
  }

  const distanceMeters = haversineDistanceMeters(input.pickup, input.destination);
  return {
    vehicle_tier: input.vehicle_tier,
    terrain_type: input.terrain_type,
    terrain_factor: terrainFactor,
    trip_distance_meters: distanceMeters,
    estimated_trip_eta_seconds: calculateTravelSeconds(
      distanceMeters,
      input.vehicle_tier,
      input.terrain_type,
      terrainFactor,
    ),
    is_stale: false,
  };
}

export function calculatePickupEta(input: PickupEtaInput): PickupEtaEstimate {
  const now = input.now ?? Date.now();
  const maxLocationAgeMs = input.max_location_age_ms ?? DEFAULT_MAX_LOCATION_AGE_MS;
  const prepBufferMinutes = input.prep_buffer_minutes ?? DEFAULT_PREP_BUFFER_MINUTES;
  const terrainFactor = input.terrain_factor ?? TERRAIN_SPEED_FACTORS[input.terrain_type];
  validateTimeOptions(now, maxLocationAgeMs);
  validateTerrainFactor(terrainFactor);
  if (!Number.isFinite(prepBufferMinutes) || prepBufferMinutes < 0) {
    throw new RangeError('prep_buffer_minutes must be a non-negative finite number.');
  }

  const isStale =
    getLocationStaleness(input.driver_location, now, maxLocationAgeMs, true) !== null ||
    getLocationStaleness(input.client_location, now, maxLocationAgeMs, true) !== null;

  if (
    isStale ||
    !isCoordinate(input.driver_location) ||
    !isCoordinate(input.client_location)
  ) {
    return {
      vehicle_tier: input.vehicle_tier,
      terrain_type: input.terrain_type,
      terrain_factor: terrainFactor,
      pickup_distance_meters: null,
      pickup_eta_seconds: null,
      is_stale: true,
      ble_homing_active: false,
    };
  }

  const distanceMeters = haversineDistanceMeters(
    input.driver_location,
    input.client_location,
  );
  return {
    vehicle_tier: input.vehicle_tier,
    terrain_type: input.terrain_type,
    terrain_factor: terrainFactor,
    pickup_distance_meters: distanceMeters,
    pickup_eta_seconds: calculateTravelSeconds(
      distanceMeters,
      input.vehicle_tier,
      input.terrain_type,
      terrainFactor,
      prepBufferMinutes,
    ),
    is_stale: false,
    ble_homing_active: distanceMeters < BLE_HOMING_THRESHOLD_METERS,
  };
}

function formatDistance(distanceMeters: number): string {
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)}M`
    : `${(distanceMeters / 1000).toFixed(1)}KM`;
}

function formatEtaMinutes(etaSeconds: number): string {
  return `${Math.ceil(etaSeconds / 60)}M`;
}

export function formatPickupEtaSms(estimate: PickupEtaEstimate): string {
  if (
    estimate.is_stale ||
    estimate.pickup_distance_meters === null ||
    estimate.pickup_eta_seconds === null
  ) {
    return 'PICKUP GPS STALE ETA N/A';
  }
  const homing = estimate.ble_homing_active ? ' BLE HOMING' : '';
  return `PICKUP ${formatDistance(estimate.pickup_distance_meters)} ETA ${formatEtaMinutes(estimate.pickup_eta_seconds)}${homing}`;
}

export function encodePickupEtaBase45(estimate: PickupEtaEstimate): string {
  return base45.encode(Buffer.from(formatPickupEtaSms(estimate), 'utf8'));
}

export function formatPickupEtaUssd(estimate: PickupEtaEstimate): string {
  if (
    estimate.is_stale ||
    estimate.pickup_distance_meters === null ||
    estimate.pickup_eta_seconds === null
  ) {
    return 'GPS STALE - ETA N/A';
  }
  const homing = estimate.ble_homing_active ? ' - BLE HOMING' : '';
  return `${formatDistance(estimate.pickup_distance_meters)} - ETA ${formatEtaMinutes(estimate.pickup_eta_seconds)}${homing}`;
}
