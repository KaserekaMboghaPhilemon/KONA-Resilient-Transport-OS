import { knex } from '../database/knex';
import type { Knex } from 'knex';

export type PassengerOrderStatus =
  | 'pending_payment'
  | 'escrow_locked'
  | 'awaiting_driver'
  | 'assigned'
  | 'en_route_pickup'
  | 'in_trip'
  | 'completed'
  | 'settled'
  | 'cancelled'
  | 'expired'
  | 'reversed';

export interface PassengerOrderRow {
  order_id: string;
  client_id: string;
  active_driver_id: string | null;
  status: PassengerOrderStatus;
  requested_h3_cell: string;
  destination_h3_cell: string;
  requested_vehicle_tier: string;
  pickup_latitude: number | string;
  pickup_longitude: number | string;
  destination_latitude: number | string;
  destination_longitude: number | string;
  terrain_type: string;
  terrain_factor: number | string;
  quoted_fare_minor: number | string;
  currency_code: string;
  driver_share_bps: number;
  kona_commission_bps: number;
  client_request_key: string;
  client_request_hash: string;
  pickup_label: string;
  destination_label: string;
  order_mode: 'NORMAL' | 'EMERGENCY';
  estimated_trip_distance_meters: number | string;
  estimated_trip_eta_seconds: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface CreatePassengerOrderRecord {
  client_id: string;
  client_request_key: string;
  client_request_hash: string;
  requested_h3_cell: string;
  destination_h3_cell: string;
  requested_vehicle_tier: string;
  pickup_latitude: number;
  pickup_longitude: number;
  destination_latitude: number;
  destination_longitude: number;
  terrain_type: string;
  terrain_factor: number;
  quoted_fare_minor: number;
  pickup_label: string;
  destination_label: string;
  order_mode: 'NORMAL' | 'EMERGENCY';
  estimated_trip_distance_meters: number;
  estimated_trip_eta_seconds: number;
}

export class TripRepository {
  public static async createPassengerOrder(
    payload: CreatePassengerOrderRecord,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<PassengerOrderRow> {
    const existing = await trx('ride_orders')
      .where({
        client_id: payload.client_id,
        client_request_key: payload.client_request_key,
      })
      .first<PassengerOrderRow>();
    if (existing) return existing;

    const inserted = await trx('ride_orders')
      .insert({
        ...payload,
        pickup_location_updated_at: new Date(),
        destination_location_updated_at: new Date(),
        status: 'pending_payment',
        currency_code: 'KES',
        driver_share_bps: 8000,
        kona_commission_bps: 2000,
      })
      .onConflict(['client_id', 'client_request_key'])
      .ignore()
      .returning('*') as PassengerOrderRow[];

    if (inserted[0]) return inserted[0];

    const concurrentOrder = await trx('ride_orders')
      .where({
        client_id: payload.client_id,
        client_request_key: payload.client_request_key,
      })
      .first<PassengerOrderRow>();
    if (concurrentOrder) return concurrentOrder;
    throw new Error('Passenger order insert did not return a persisted record.');
  }

  public static async getPassengerOrder(
    clientId: string,
    orderId: string,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<PassengerOrderRow | undefined> {
    return trx('ride_orders')
      .where({ client_id: clientId, order_id: orderId })
      .first<PassengerOrderRow>();
  }

  public static async cancelPassengerOrder(
    clientId: string,
    orderId: string,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<PassengerOrderRow | undefined> {
    const cancelled = await trx('ride_orders')
      .where({ client_id: clientId, order_id: orderId })
      .whereIn('status', ['pending_payment', 'awaiting_driver'])
      .update({ status: 'cancelled', cancelled_at: new Date(), updated_at: new Date() })
      .returning('*') as PassengerOrderRow[];
    return cancelled[0];
  }

  public static async createTripRecord(
    payload: Record<string, unknown>,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<void> {
    await trx('trips').insert({
      order_id: payload.order_id,
      driver_id: payload.driver_id,
      origin:
        typeof payload.origin === 'object'
          ? JSON.stringify(payload.origin)
          : payload.origin,
      destination:
        typeof payload.destination === 'object'
          ? JSON.stringify(payload.destination)
          : payload.destination,
      status: 'ASSIGNED',
      created_at: new Date(),
    });
  }

  public static async updateTripStatus(
    tripId: string,
    status: string,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<void> {
    await trx('trips').where({ order_id: tripId }).update({
      status,
      updated_at: new Date(),
    });
  }

  public static async updateTripFare(
    tripId: string,
    amount: number,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<void> {
    await trx('trips').where({ order_id: tripId }).update({
      fare_amount: amount,
      updated_at: new Date(),
    });
  }

  public static async terminateTripLifecycle(
    tripId: string,
    payload: Record<string, unknown>,
    trx: Knex | Knex.Transaction = knex,
  ): Promise<void> {
    await trx('trips').where({ order_id: tripId }).update({
      status: 'COMPLETED',
      updated_at: new Date(),
    });

    await trx('driver_ledgers').insert({
      order_id: tripId,
      driver_id: payload.driver_id,
      amount: payload.final_fare,
      transaction_type: 'TRIP_SETTLEMENT',
      created_at: new Date(),
    });
  }

  /**
   * Fetches any active (uncompleted) trips from the database.
   * Used for crash recovery: if a trip remains in ACTIVE state after device boot,
   * the app should restart background location tracking (Sprint 8.5).
   *
   * @returns Array of trip objects with at least order_id field.
   */
  public static async getActiveTripIds(): Promise<string[]> {
    try {
      const rows = await knex('trips')
        .where({ status: 'ACTIVE' })
        .select('order_id');

      return rows.map((row: { order_id: string }) => row.order_id);
    } catch (error) {
      console.error('[TripRepository] Failed to fetch active trips:', error);
      return [];
    }
  }

  public static async flagDriverForAudit(
    driverId: string,
    reason: string = 'SUSPENDED_AUDIT',
  ): Promise<void> {
    await knex('driver_states')
      .where({ driver_id: driverId })
      .update({
        availability_status: 'locked',
        lockout_reason: reason,
        updated_at: new Date(),
      });
  }
}
