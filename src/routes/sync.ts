import { Request, Response, Router } from 'express';
import { knex } from '../database/knex';
import { authorizeRole } from '../middleware/authorizeRole';
import {
  OfflineLedgerVerificationError,
  OfflineLedgerBatchInput,
  SignatureAuthenticationError,
  SyncController,
} from '../controllers/SyncController';
import type { KonaSyncAction } from '../controllers/SyncController';
import {
  buildVehicleMatchedDispatchOffers,
  isTerrainType,
  isVehicleTier,
  type LocationSnapshot,
  type TerrainType,
  type VehicleTier,
} from '../services/DistanceEtaService';

interface SyncIngestResponse {
  status: 'ok' | 'error';
  message: string;
  acceptedRows?: number;
  breachType?: string;
  failedRowId?: number;
}

const router = Router();
const ORDER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface DispatchOfferRow {
  dispatch_offer_id: string;
  order_id: string;
  source_h3_cell: string;
  proximity_ring: number;
  allocation_mode: string;
  expires_at: Date | string;
  driver_id: string;
  driver_vehicle_tier: string | null;
  requested_vehicle_tier: string | null;
  pickup_latitude: number | string | null;
  pickup_longitude: number | string | null;
  pickup_location_updated_at: Date | string | null;
  destination_latitude: number | string | null;
  destination_longitude: number | string | null;
  destination_location_updated_at: Date | string | null;
  terrain_type: string | null;
  terrain_factor: number | string | null;
}

function toLocationTimestamp(value: Date | string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  const numericTimestamp = Number(value);
  return Number.isFinite(numericTimestamp) ? numericTimestamp : Date.parse(value);
}

function toCoordinate(value: number | string | null): number | null {
  return value === null ? null : Number(value);
}

router.post(
  '/action',
  async (
    req: Request<unknown, SyncIngestResponse, Partial<KonaSyncAction> & { order_id?: string }>,
    res: Response<SyncIngestResponse>,
  ): Promise<void> => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ status: 'error', message: 'A JSON action body is required.' });
        return;
      }

      const payload =
        body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? { ...body.payload }
          : body.payload;
      if (payload && typeof payload === 'object' && !Array.isArray(payload) && body.order_id) {
        payload.order_id = payload.order_id ?? body.order_id;
      }

      await SyncController.executeAction({
        ...body,
        action_type:
          typeof body.action_type === 'string'
            ? body.action_type.toUpperCase()
            : body.action_type,
        payload,
      });

      res.status(200).json({ status: 'ok', message: 'Action processed successfully.' });
    } catch (error) {
      if (error instanceof SignatureAuthenticationError) {
        res.status(401).json({ status: 'error', message: error.message });
        return;
      }

      const message =
        error instanceof Error ? error.message : 'Unexpected sync action error.';
      res.status(400).json({ status: 'error', message });
    }
  },
);

router.post(
  '/offline-batch',
  async (
    req: Request<unknown, SyncIngestResponse, OfflineLedgerBatchInput>,
    res: Response<SyncIngestResponse>,
  ): Promise<void> => {
    try {
      const result = await SyncController.ingestOfflineLedgerBatch(req.body);
      res.status(200).json({
        status: 'ok',
        message: 'Offline batch reconciled and committed successfully.',
        acceptedRows: result.acceptedRows,
      });
      return;
    } catch (error) {
      if (error instanceof OfflineLedgerVerificationError) {
        res.status(400).json({
          status: 'error',
          message: 'Offline ledger verification failed. Driver profile flagged SUSPENDED_AUDIT.',
          breachType: error.breachType,
          failedRowId: error.failedRowId,
        });
        return;
      }

      if (error instanceof SignatureAuthenticationError) {
        res.status(401).json({
          status: 'error',
          message: error.message,
        });
        return;
      }

      const message =
        error instanceof Error ? error.message : 'Unexpected sync ingestion error.';
      res.status(500).json({
        status: 'error',
        message,
      });
    }
  },
);

router.get(
  '/dispatch-offers/:orderId',
  authorizeRole({ allowedRoles: ['driver'] }),
  async (req: Request, res: Response): Promise<void> => {
    const orderId = typeof req.params.orderId === 'string' ? req.params.orderId : '';
    if (!ORDER_ID_PATTERN.test(orderId)) {
      res.status(400).json({ status: 'error', message: 'orderId must be a UUID.' });
      return;
    }

    const identity = req.authIdentity;
    if (!identity) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    try {
      const offer = await knex('dispatch_offers as o')
        .join('ride_orders as ro', 'ro.order_id', 'o.order_id')
        .join('drivers as d', 'd.driver_id', 'o.driver_id')
        .select(
          'o.dispatch_offer_id',
          'o.order_id',
          'o.source_h3_cell',
          'o.proximity_ring',
          'o.allocation_mode',
          'o.expires_at',
          'o.driver_id',
          'd.vehicle_tier as driver_vehicle_tier',
          'ro.requested_vehicle_tier',
          'ro.pickup_latitude',
          'ro.pickup_longitude',
          'ro.pickup_location_updated_at',
          'ro.destination_latitude',
          'ro.destination_longitude',
          'ro.destination_location_updated_at',
          'ro.terrain_type',
          'ro.terrain_factor',
        )
        .where('o.order_id', orderId)
        .andWhere('o.driver_id', identity.userId)
        .andWhere('o.status', 'offered')
        .andWhere('o.expires_at', '>', new Date())
        .whereNull('ro.active_driver_id')
        .first<DispatchOfferRow>();

      if (!offer) {
        res.status(404).json({ status: 'error', message: 'Dispatch offer not found.' });
        return;
      }

      const requestedTier: VehicleTier | null = isVehicleTier(offer.requested_vehicle_tier)
        ? offer.requested_vehicle_tier
        : null;
      const driverTier: VehicleTier | null = isVehicleTier(offer.driver_vehicle_tier)
        ? offer.driver_vehicle_tier
        : null;
      if (
        offer.requested_vehicle_tier !== null &&
        (!requestedTier || !driverTier || driverTier !== requestedTier)
      ) {
        res.status(404).json({ status: 'error', message: 'Dispatch offer not found.' });
        return;
      }

      const terrainType: TerrainType | null = isTerrainType(offer.terrain_type)
        ? offer.terrain_type
        : null;
      const basePayload = {
        dispatch_offer_id: offer.dispatch_offer_id,
        source_h3_cell: offer.source_h3_cell,
        proximity_ring: offer.proximity_ring,
        allocation_mode: offer.allocation_mode,
        expires_at: offer.expires_at,
      };
      let payload: Record<string, unknown> & {
        trip_distance_meters: number | null;
        estimated_vehicle_tier: VehicleTier | null;
        estimated_trip_eta_seconds: number | null;
        distance_estimate_is_stale: boolean;
      };

      if (requestedTier && driverTier && terrainType) {
        const [preparedOffer] = buildVehicleMatchedDispatchOffers({
          eligible_drivers: [{ driver_id: offer.driver_id, vehicle_tier: driverTier }],
          pickup: {
            latitude: toCoordinate(offer.pickup_latitude),
            longitude: toCoordinate(offer.pickup_longitude),
            timestamp: toLocationTimestamp(offer.pickup_location_updated_at),
          },
          destination: {
            latitude: toCoordinate(offer.destination_latitude),
            longitude: toCoordinate(offer.destination_longitude),
            timestamp: toLocationTimestamp(offer.destination_location_updated_at),
          },
          vehicle_tier: requestedTier,
          terrain_type: terrainType,
          terrain_factor:
            offer.terrain_factor === null ? undefined : Number(offer.terrain_factor),
          offer_payload: basePayload,
        });
        payload = preparedOffer.payload;
      } else {
        payload = {
          ...basePayload,
          trip_distance_meters: null,
          estimated_vehicle_tier: requestedTier,
          estimated_trip_eta_seconds: null,
          distance_estimate_is_stale: true,
        };
      }

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        status: payload.distance_estimate_is_stale ? 'stale' : 'ok',
        offer: {
          dispatch_offer_id: offer.dispatch_offer_id,
          order_id: offer.order_id,
          payload,
        },
      });
    } catch (error) {
      console.error('[sync] Failed to load vehicle-matched dispatch offer:', error);
      res.status(500).json({
        status: 'error',
        message: 'Dispatch offer is temporarily unavailable.',
      });
    }
  },
);

export default router;
