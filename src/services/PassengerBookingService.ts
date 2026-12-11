import { createHash, randomUUID } from 'node:crypto';
import { latLngToCell } from 'h3-js';
import { HttpValidationError } from '../middleware/errorHandler';
import {
  calculatePreAcceptanceEstimate,
  TERRAIN_SPEED_FACTORS,
  type TerrainType,
  type VehicleTier,
} from './DistanceEtaService';
import {
  TripRepository,
  type CreatePassengerOrderRecord,
  type PassengerOrderRow,
  type PassengerOrderStatus,
} from '../repositories/TripRepository';

export type PassengerFleetTier =
  | 'BODA_BODA'
  | 'SMALL_CAR_TAXI'
  | 'MINIBUS_BUS'
  | 'CARGO_LORRY';
export type PassengerTerrain = 'PAVED' | 'GRAVEL' | 'MUD_TRACK';
export type PassengerOrderMode = 'NORMAL' | 'EMERGENCY';

export interface PassengerRoutePoint {
  label: string;
  latitude: number;
  longitude: number;
}

export interface PassengerBookingInput {
  pickup: PassengerRoutePoint;
  destination: PassengerRoutePoint;
  vehicle_tier: PassengerFleetTier;
  terrain_type: PassengerTerrain;
  order_mode: PassengerOrderMode;
}

export interface PassengerQuote {
  quote_id: string;
  expires_at: string;
  vehicle_tier: PassengerFleetTier;
  terrain_type: PassengerTerrain;
  order_mode: PassengerOrderMode;
  trip_distance_meters: number;
  estimated_trip_eta_seconds: number;
  fare: {
    currency: 'KES';
    base_minor: number;
    terrain_adjustment_minor: number;
    total_minor: number;
  };
  fare_by_tier_minor: Readonly<Record<PassengerFleetTier, number>>;
  terrain_adjustments_minor: Readonly<Record<PassengerTerrain, number>>;
}

export interface PassengerOrder {
  order_id: string;
  status: PassengerOrderStatus;
  active_driver_id: string | null;
  pickup_label: string;
  destination_label: string;
  vehicle_tier: PassengerFleetTier;
  terrain_type: PassengerTerrain;
  order_mode: PassengerOrderMode;
  trip_distance_meters: number;
  estimated_trip_eta_seconds: number;
  fare: PassengerQuote['fare'];
  created_at: string;
}

export interface PassengerOrderStore {
  createPassengerOrder(record: CreatePassengerOrderRecord): Promise<PassengerOrderRow>;
  getPassengerOrder(clientId: string, orderId: string): Promise<PassengerOrderRow | undefined>;
  cancelPassengerOrder(clientId: string, orderId: string): Promise<PassengerOrderRow | undefined>;
}

const TIER_MAPPING: Readonly<Record<PassengerFleetTier, VehicleTier>> = {
  BODA_BODA: 'Boda-Boda',
  SMALL_CAR_TAXI: 'Small Car-Taxi',
  MINIBUS_BUS: 'Minibus/Bus',
  CARGO_LORRY: 'Cargo-Lorry',
};

const TERRAIN_MAPPING: Readonly<Record<PassengerTerrain, TerrainType>> = {
  PAVED: 'Paved',
  GRAVEL: 'Gravel',
  MUD_TRACK: 'Mud Track',
};

const BASE_FARES_MINOR: Readonly<Record<PassengerFleetTier, number>> = {
  BODA_BODA: 45_000,
  SMALL_CAR_TAXI: 120_000,
  MINIBUS_BUS: 60_000,
  CARGO_LORRY: 380_000,
};

const TERRAIN_FARES_MINOR: Readonly<Record<PassengerTerrain, number>> = {
  PAVED: 0,
  GRAVEL: 8_000,
  MUD_TRACK: 15_000,
};

const repositoryStore: PassengerOrderStore = {
  createPassengerOrder: TripRepository.createPassengerOrder,
  getPassengerOrder: TripRepository.getPassengerOrder,
  cancelPassengerOrder: TripRepository.cancelPassengerOrder,
};

export class PassengerBookingService {
  constructor(
    private readonly store: PassengerOrderStore = repositoryStore,
    private readonly now: () => number = () => Date.now(),
  ) {}

  createQuote(input: PassengerBookingInput): PassengerQuote {
    const now = this.now();
    const estimate = calculatePreAcceptanceEstimate({
      pickup: {
        latitude: input.pickup.latitude,
        longitude: input.pickup.longitude,
        timestamp: now,
      },
      destination: {
        latitude: input.destination.latitude,
        longitude: input.destination.longitude,
        timestamp: now,
      },
      vehicle_tier: TIER_MAPPING[input.vehicle_tier],
      terrain_type: TERRAIN_MAPPING[input.terrain_type],
      now,
    });
    if (
      estimate.is_stale ||
      estimate.trip_distance_meters === null ||
      estimate.estimated_trip_eta_seconds === null
    ) {
      throw new HttpValidationError(
        422,
        'QUOTE_UNAVAILABLE',
        'A route estimate could not be calculated from the supplied coordinates.',
      );
    }

    const baseMinor = BASE_FARES_MINOR[input.vehicle_tier];
    const terrainAdjustmentMinor = TERRAIN_FARES_MINOR[input.terrain_type];
    return {
      quote_id: randomUUID(),
      expires_at: new Date(now + 5 * 60_000).toISOString(),
      vehicle_tier: input.vehicle_tier,
      terrain_type: input.terrain_type,
      order_mode: input.order_mode,
      trip_distance_meters: estimate.trip_distance_meters,
      estimated_trip_eta_seconds: estimate.estimated_trip_eta_seconds,
      fare: {
        currency: 'KES',
        base_minor: baseMinor,
        terrain_adjustment_minor: terrainAdjustmentMinor,
        total_minor: baseMinor + terrainAdjustmentMinor,
      },
      fare_by_tier_minor: Object.fromEntries(
        Object.entries(BASE_FARES_MINOR).map(([tier, fare]) => [
          tier,
          fare + terrainAdjustmentMinor,
        ]),
      ) as Record<PassengerFleetTier, number>,
      terrain_adjustments_minor: TERRAIN_FARES_MINOR,
    };
  }

  async createOrder(
    clientId: string,
    idempotencyKey: string,
    input: PassengerBookingInput,
  ): Promise<PassengerOrder> {
    const quote = this.createQuote(input);
    const requestHash = createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const record: CreatePassengerOrderRecord = {
      client_id: clientId,
      client_request_key: idempotencyKey,
      client_request_hash: requestHash,
      requested_h3_cell: latLngToCell(
        input.pickup.latitude,
        input.pickup.longitude,
        9,
      ),
      destination_h3_cell: latLngToCell(
        input.destination.latitude,
        input.destination.longitude,
        9,
      ),
      requested_vehicle_tier: TIER_MAPPING[input.vehicle_tier],
      pickup_latitude: input.pickup.latitude,
      pickup_longitude: input.pickup.longitude,
      destination_latitude: input.destination.latitude,
      destination_longitude: input.destination.longitude,
      terrain_type: TERRAIN_MAPPING[input.terrain_type],
      terrain_factor: TERRAIN_SPEED_FACTORS[TERRAIN_MAPPING[input.terrain_type]],
      quoted_fare_minor: quote.fare.total_minor,
      pickup_label: input.pickup.label,
      destination_label: input.destination.label,
      order_mode: input.order_mode,
      estimated_trip_distance_meters: quote.trip_distance_meters,
      estimated_trip_eta_seconds: quote.estimated_trip_eta_seconds,
    };
    const row = await this.store.createPassengerOrder(record);
    if (row.client_request_hash !== requestHash) {
      throw new HttpValidationError(
        409,
        'IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different passenger order.',
      );
    }
    return toPassengerOrder(row);
  }

  async getOrder(clientId: string, orderId: string): Promise<PassengerOrder> {
    const row = await this.store.getPassengerOrder(clientId, orderId);
    if (!row) {
      throw new HttpValidationError(404, 'ORDER_NOT_FOUND', 'Passenger order was not found.');
    }
    return toPassengerOrder(row);
  }

  async cancelOrder(clientId: string, orderId: string): Promise<PassengerOrder> {
    const cancelled = await this.store.cancelPassengerOrder(clientId, orderId);
    if (cancelled) return toPassengerOrder(cancelled);
    const current = await this.store.getPassengerOrder(clientId, orderId);
    if (!current) {
      throw new HttpValidationError(404, 'ORDER_NOT_FOUND', 'Passenger order was not found.');
    }
    if (current.status === 'cancelled') return toPassengerOrder(current);
    throw new HttpValidationError(
      409,
      'ORDER_CANNOT_BE_CANCELLED',
      'This order can no longer be cancelled.',
    );
  }
}

function toPassengerOrder(row: PassengerOrderRow): PassengerOrder {
  const tier = Object.entries(TIER_MAPPING).find(([, vehicle]) => vehicle === row.requested_vehicle_tier)?.[0];
  const terrain = Object.entries(TERRAIN_MAPPING).find(([, value]) => value === row.terrain_type)?.[0];
  if (
    !tier ||
    !terrain ||
    (tier !== 'BODA_BODA' &&
      tier !== 'SMALL_CAR_TAXI' &&
      tier !== 'MINIBUS_BUS' &&
      tier !== 'CARGO_LORRY') ||
    (terrain !== 'PAVED' && terrain !== 'GRAVEL' && terrain !== 'MUD_TRACK')
  ) {
    throw new Error('Stored passenger order contains an unsupported tier or terrain value.');
  }

  const totalMinor = Number(row.quoted_fare_minor);
  const baseMinor = BASE_FARES_MINOR[tier];
  const terrainAdjustmentMinor = TERRAIN_FARES_MINOR[terrain];
  if (!Number.isFinite(totalMinor)) {
    throw new Error('Stored passenger order contains an invalid fare amount.');
  }
  return {
    order_id: row.order_id,
    status: row.status,
    active_driver_id: row.active_driver_id,
    pickup_label: row.pickup_label,
    destination_label: row.destination_label,
    vehicle_tier: tier,
    terrain_type: terrain,
    order_mode: row.order_mode,
    trip_distance_meters: Number(row.estimated_trip_distance_meters),
    estimated_trip_eta_seconds: row.estimated_trip_eta_seconds,
    fare: {
      currency: 'KES',
      base_minor: baseMinor,
      terrain_adjustment_minor: terrainAdjustmentMinor,
      total_minor: totalMinor,
    },
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString(),
  };
}
