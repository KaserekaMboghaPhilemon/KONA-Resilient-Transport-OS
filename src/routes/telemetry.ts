import { Request, Response, Router } from 'express';
import { createHash } from 'node:crypto';
import base45 from 'base45';
import { knex } from '../database/knex';
import { authorizeRole } from '../middleware/authorizeRole';
import { DriverSecretRepository } from '../repositories/DriverSecretRepository';
import { CryptoSignatureEngine } from '../services/CryptoSignatureEngine';
import {
  calculatePickupEta,
  encodePickupEtaBase45,
  formatPickupEtaSms,
  formatPickupEtaUssd,
  isTerrainType,
  isVehicleTier,
  type LocationSnapshot,
  type TerrainType,
  type VehicleTier,
} from '../services/DistanceEtaService';
import {
  formatPickupCues,
  getBleScanPolicy,
  getUnmappedPickupGuidance,
  isValidPickupAnchor,
  type PickupAnchorResolution,
} from '../services/LastMeterPickupService';
import {
  isRequestTimestampValid,
  REQUEST_CLOCK_SKEW_MS,
  telemetrySignaturePayload,
  type TelemetryBatchBody,
} from '../utils/TelemetryAuth';

interface TelemetryPointRow {
  trip_id: string;
  latitude: number;
  longitude: number;
  speed: number | null;
  accuracy_meters: number | null;
  timestamp: number;
}

export const MAX_TELEMETRY_BATCH_POINTS = 10;
export const MAX_TELEMETRY_PAYLOAD_B45_LENGTH = 16_384;
const MAX_DECODED_TELEMETRY_BYTES = 8_192;
const MIN_TELEMETRY_TIMESTAMP_MS = Date.UTC(2000, 0, 1);
const MAX_TELEMETRY_SPEED_METERS_PER_SECOND = 100;
const TRIP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BASE45_PATTERN = /^[0-9A-Z $%*+\-./:]+$/;
const DECIMAL_PATTERN = /^-?\d+(?:\.\d+)?$/;

interface PickupEtaOrderRow {
  order_id: string;
  client_id: string;
  active_driver_id: string | null;
  status: string;
  pickup_latitude: number | string | null;
  pickup_longitude: number | string | null;
  pickup_location_updated_at: Date | string | null;
  pickup_anchor_h3_cell: string | null;
  pickup_anchor_h3_res: number | string | null;
  pickup_accuracy_meters: number | string | null;
  pickup_landmark: string | null;
  voice_cue_code: string | null;
  voice_cue_text: string | null;
  terrain_type: string | null;
  terrain_factor: number | string | null;
  confirmed_vehicle_tier: string | null;
  driver_vehicle_tier: string | null;
}

interface LatestTelemetryRow {
  latitude: number | string;
  longitude: number | string;
  timestamp: number | string;
}

export class TelemetryValidationError extends TypeError {}
export class TelemetryAuthenticationError extends Error {}
export class TelemetryPayloadTooLargeError extends Error {}
export class TelemetryConflictError extends Error {}

const router = Router();

function isTelemetryBatchBody(value: unknown): value is TelemetryBatchBody {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const body = value as Partial<TelemetryBatchBody>;
  return (
    typeof body.trip_id === 'string' &&
    typeof body.payload_b45 === 'string' &&
    typeof body.point_count === 'number' &&
    typeof body.idempotency_key === 'string' &&
    (body.accuracy_meters === undefined ||
      (Array.isArray(body.accuracy_meters) &&
        body.accuracy_meters.every(
          (accuracy) => accuracy === null || typeof accuracy === 'number',
        ))) &&
    (body.request_timestamp === undefined ||
      typeof body.request_timestamp === 'number')
  );
}

function decodeTelemetryPayload(body: TelemetryBatchBody): TelemetryPointRow[] {
  if (!TRIP_ID_PATTERN.test(body.trip_id)) {
    throw new TelemetryValidationError('trip_id must be a UUID.');
  }
  if (body.payload_b45.length > MAX_TELEMETRY_PAYLOAD_B45_LENGTH) {
    throw new TelemetryPayloadTooLargeError('Telemetry Base45 payload exceeds the size limit.');
  }
  if (
    body.payload_b45.length === 0 ||
    !BASE45_PATTERN.test(body.payload_b45) ||
    !/^[a-f\d]{64}$/i.test(body.idempotency_key) ||
    !Number.isInteger(body.point_count) ||
    body.point_count < 1 ||
    body.point_count > MAX_TELEMETRY_BATCH_POINTS
  ) {
    throw new TelemetryValidationError('Invalid telemetry batch envelope.');
  }

  let decodedBytes: Buffer;
  try {
    decodedBytes = base45.decode(body.payload_b45);
  } catch {
    throw new TelemetryValidationError('Telemetry payload is not valid Base45.');
  }
  if (
    decodedBytes.length > MAX_DECODED_TELEMETRY_BYTES ||
    !Buffer.from(decodedBytes.toString('utf8'), 'utf8').equals(decodedBytes)
  ) {
    throw new TelemetryPayloadTooLargeError('Decoded telemetry payload is invalid or too large.');
  }

  const decoded = decodedBytes.toString('utf8');
  const separator = decoded.indexOf('|');
  if (separator <= 0 || decoded.slice(0, separator) !== body.trip_id) {
    throw new TelemetryValidationError('Telemetry payload trip_id mismatch.');
  }

  const pointStrings = decoded.slice(separator + 1).split(';');
  if (
    pointStrings.length !== body.point_count ||
    pointStrings.length > MAX_TELEMETRY_BATCH_POINTS
  ) {
    throw new TelemetryValidationError('Telemetry point count does not match the payload.');
  }
  if (
    body.accuracy_meters !== undefined &&
    body.accuracy_meters.length !== pointStrings.length
  ) {
    throw new TelemetryValidationError(
      'Telemetry accuracy count does not match the payload.',
    );
  }

  const now = Date.now();
  return pointStrings.map((point, index): TelemetryPointRow => {
    const fields = point.split(',');
    if (fields.length !== 4) {
      throw new TelemetryValidationError('Telemetry point must contain four fields.');
    }

    const [latitudeText, longitudeText, speedText, timestampText] = fields;
    if (
      !DECIMAL_PATTERN.test(latitudeText) ||
      !DECIMAL_PATTERN.test(longitudeText) ||
      (speedText !== '' && !DECIMAL_PATTERN.test(speedText)) ||
      !/^\d+$/.test(timestampText)
    ) {
      throw new TelemetryValidationError('Telemetry point contains a malformed numeric field.');
    }

    const latitude = Number(latitudeText);
    const longitude = Number(longitudeText);
    const speed = speedText === '' ? null : Number(speedText);
    const timestamp = Number(timestampText);
    const accuracy =
      body.accuracy_meters === undefined ? null : body.accuracy_meters[index] ?? null;
    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      (speed !== null &&
        (!Number.isFinite(speed) ||
          speed < 0 ||
          speed > MAX_TELEMETRY_SPEED_METERS_PER_SECOND)) ||
      (accuracy !== null &&
        (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100_000)) ||
      !Number.isSafeInteger(timestamp) ||
      timestamp < MIN_TELEMETRY_TIMESTAMP_MS ||
      timestamp > now + REQUEST_CLOCK_SKEW_MS
    ) {
      throw new TelemetryValidationError('Telemetry point is outside accepted bounds.');
    }
    return {
      trip_id: body.trip_id,
      latitude,
      longitude,
      speed,
      accuracy_meters: accuracy,
      timestamp,
    };
  });
}

function timestampMilliseconds(value: Date | string | number | null): number | null {
  if (value === null) {
    return null;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === 'number') {
    return value;
  }
  const numericTimestamp = Number(value);
  return Number.isFinite(numericTimestamp) ? numericTimestamp : Date.parse(value);
}

function coordinateNumber(value: number | string | null): number | null {
  if (value === null) {
    return null;
  }
  return Number(value);
}

export async function storeTelemetryBatch(
  body: TelemetryBatchBody,
  authenticatedDriverId: string,
): Promise<number> {
  if (!isTelemetryBatchBody(body)) {
    throw new TelemetryValidationError('Invalid telemetry batch envelope.');
  }
  const driverId = authenticatedDriverId.trim();
  if (!TRIP_ID_PATTERN.test(driverId)) {
    throw new TelemetryAuthenticationError('Authenticated driver identity is required.');
  }

  const pointRows = decodeTelemetryPayload(body);
  const payloadHash = createHash('sha256')
    .update(body.payload_b45)
    .update(
      body.accuracy_meters === undefined
        ? ''
        : `\naccuracy-v1\n${JSON.stringify(body.accuracy_meters)}`,
    )
    .digest('hex');
  return knex.transaction(async (trx) => {
    const assignedTrip = await trx('trips')
      .where({ order_id: body.trip_id, driver_id: driverId })
      .first('order_id');
    if (!assignedTrip) {
      throw new TelemetryAuthenticationError('Authenticated driver is not assigned to this trip.');
    }

    const [insertedBatch] = await trx('telemetry_ingestion_batches')
      .insert({
        idempotency_key: body.idempotency_key,
        trip_id: body.trip_id,
        driver_id: driverId,
        payload_sha256: payloadHash,
        accepted_points: pointRows.length,
      })
      .onConflict('idempotency_key')
      .ignore()
      .returning('idempotency_key');

    if (!insertedBatch) {
      const existingBatch = await trx('telemetry_ingestion_batches')
        .where({ idempotency_key: body.idempotency_key })
        .first<{ trip_id: string; driver_id: string; payload_sha256: string; accepted_points: number }>();
      if (
        !existingBatch ||
        existingBatch.trip_id !== body.trip_id ||
        existingBatch.driver_id !== driverId ||
        existingBatch.payload_sha256 !== payloadHash ||
        existingBatch.accepted_points !== pointRows.length
      ) {
        throw new TelemetryConflictError('Telemetry idempotency key conflicts with another payload.');
      }
      return existingBatch.accepted_points;
    }

    await trx('trip_telemetry_points').insert(pointRows);
    return pointRows.length;
  });
}

router.post(
  '/batch',
  async (
    req: Request<unknown, { status: string; message: string; acceptedPoints?: number }, TelemetryBatchBody>,
    res: Response,
  ): Promise<void> => {
    try {
      if (!isTelemetryBatchBody(req.body)) {
        throw new TelemetryValidationError('Invalid telemetry batch envelope.');
      }

      const body = req.body;
      if (
        body.request_timestamp !== undefined &&
        !isRequestTimestampValid(body.request_timestamp)
      ) {
        throw new TelemetryAuthenticationError(
          'Telemetry request timestamp is outside the accepted clock-skew window.',
        );
      }
      const driverId = req.header('x-kona-driver-id')?.trim() ?? '';
      const signature = req.header('x-kona-signature')?.trim() ?? '';
      if (!TRIP_ID_PATTERN.test(driverId) || !signature) {
        throw new TelemetryAuthenticationError('Driver authentication headers are required.');
      }

      const secret = await DriverSecretRepository.getSecretByDriverId(driverId);
      if (
        !secret ||
        !(await CryptoSignatureEngine.verifyStrongSignature(
          telemetrySignaturePayload(body),
          signature,
          secret,
        ))
      ) {
        throw new TelemetryAuthenticationError('Telemetry driver authentication failed.');
      }

      const acceptedPoints = await storeTelemetryBatch(body, driverId);
      res.status(200).json({
        status: 'ok',
        message: 'Telemetry batch stored.',
        acceptedPoints,
      });
    } catch (error) {
      if (error instanceof TelemetryPayloadTooLargeError) {
        res.status(413).json({ status: 'error', message: error.message });
        return;
      }
      if (error instanceof TelemetryValidationError) {
        res.status(400).json({ status: 'error', message: error.message });
        return;
      }
      if (error instanceof TelemetryAuthenticationError) {
        res.status(401).json({ status: 'error', message: error.message });
        return;
      }
      if (error instanceof TelemetryConflictError) {
        res.status(409).json({ status: 'error', message: error.message });
        return;
      }
      console.error('[telemetry] Failed to store authenticated telemetry batch:', error);
      res.status(500).json({
        status: 'error',
        message: 'Telemetry storage is temporarily unavailable.',
      });
    }
  },
);

router.get(
  '/pickup-eta/:tripId',
  authorizeRole({ allowedRoles: ['driver', 'client', 'guest'] }),
  async (req: Request, res: Response): Promise<void> => {
    const tripId = typeof req.params.tripId === 'string' ? req.params.tripId : '';
    if (!TRIP_ID_PATTERN.test(tripId)) {
      res.status(400).json({ status: 'error', message: 'tripId must be a UUID.' });
      return;
    }

    const identity = req.authIdentity;
    if (!identity) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    try {
      const order = await knex('ride_orders as ro')
        .leftJoin('drivers as d', 'd.driver_id', 'ro.active_driver_id')
        .select(
          'ro.order_id',
          'ro.client_id',
          'ro.active_driver_id',
          'ro.status',
          'ro.pickup_latitude',
          'ro.pickup_longitude',
          'ro.pickup_location_updated_at',
          'ro.pickup_anchor_h3_cell',
          'ro.pickup_anchor_h3_res',
          'ro.pickup_accuracy_meters',
          'ro.pickup_landmark',
          'ro.voice_cue_code',
          'ro.voice_cue_text',
          'ro.terrain_type',
          'ro.terrain_factor',
          'ro.confirmed_vehicle_tier',
          'd.vehicle_tier as driver_vehicle_tier',
        )
        .where('ro.order_id', tripId)
        .first<PickupEtaOrderRow>();

      let guestOwnsOrder = false;
      if (identity.role === 'guest' && order) {
        const guestSession = await knex('guest_sessions')
          .where({
            guest_session_id: identity.userId,
            active_order_id: tripId,
          })
          .where('expires_at', '>', new Date())
          .first('guest_session_id');
        guestOwnsOrder = Boolean(guestSession);
      }

      const ownsOrder =
        order &&
        ((identity.role === 'driver' && order.active_driver_id === identity.userId) ||
          (identity.role === 'client' && order.client_id === identity.userId) ||
          (identity.role === 'guest' && guestOwnsOrder));
      if (!ownsOrder) {
        res.status(404).json({ status: 'error', message: 'Trip not found.' });
        return;
      }
      if (!order.active_driver_id || !['assigned', 'en_route_pickup'].includes(order.status)) {
        res.status(409).json({
          status: 'error',
          message: 'Pickup ETA is available only after driver assignment and before trip start.',
        });
        return;
      }

      const vehicleTierValue = order.confirmed_vehicle_tier ?? order.driver_vehicle_tier;
      const vehicleTier: VehicleTier | null = isVehicleTier(vehicleTierValue)
        ? vehicleTierValue
        : null;
      const terrainType: TerrainType | null = isTerrainType(order.terrain_type)
        ? order.terrain_type
        : null;
      if (!vehicleTier || !terrainType) {
        res.status(503).json({
          status: 'unavailable',
          is_stale: true,
          message: 'Pickup ETA is unavailable until confirmed vehicle and terrain metadata exist.',
        });
        return;
      }

      const latestTelemetry = await knex('trip_telemetry_points')
        .where({ trip_id: tripId })
        .orderBy('timestamp', 'desc')
        .first<LatestTelemetryRow>();
      const driverLocation: LocationSnapshot = latestTelemetry
        ? {
            latitude: coordinateNumber(latestTelemetry.latitude),
            longitude: coordinateNumber(latestTelemetry.longitude),
            timestamp: Number(latestTelemetry.timestamp),
          }
        : {};
      const clientLocation: LocationSnapshot = {
        latitude: coordinateNumber(order.pickup_latitude),
        longitude: coordinateNumber(order.pickup_longitude),
        timestamp: timestampMilliseconds(order.pickup_location_updated_at),
      };
      const estimate = calculatePickupEta({
        driver_location: driverLocation,
        client_location: clientLocation,
        vehicle_tier: vehicleTier,
        terrain_type: terrainType,
        terrain_factor:
          order.terrain_factor === null ? undefined : Number(order.terrain_factor),
      });
      const hasPickupCoordinates =
        clientLocation.latitude !== null &&
        Number.isFinite(clientLocation.latitude) &&
        clientLocation.longitude !== null &&
        Number.isFinite(clientLocation.longitude);
      const pickupAnchorResolution =
        order.pickup_anchor_h3_res === null
          ? null
          : Number(order.pickup_anchor_h3_res);
      const pickupAnchorIsValid = isValidPickupAnchor(
        order.pickup_anchor_h3_cell,
        pickupAnchorResolution,
      );
      const unmappedPickupGuidance = getUnmappedPickupGuidance({
        has_coordinates: hasPickupCoordinates,
        accuracy_meters:
          order.pickup_accuracy_meters === null
            ? undefined
            : Number(order.pickup_accuracy_meters),
        pickup_anchor: pickupAnchorIsValid
          ? {
              cell: order.pickup_anchor_h3_cell!,
              resolution: pickupAnchorResolution as PickupAnchorResolution,
            }
          : null,
      });
      const pickupCues = formatPickupCues({
        pickup_landmark: order.pickup_landmark,
        voice_cue_code: order.voice_cue_code,
        voice_cue_text: order.voice_cue_text,
      });
      const hasPickupCues =
        pickupCues.app.pickup_landmark !== null ||
        pickupCues.app.voice_cue_code !== null ||
        pickupCues.app.voice_cue_text !== null;
      const bleScanPolicy = getBleScanPolicy({
        ble_homing_active: estimate.ble_homing_active,
        pickup_distance_meters: estimate.pickup_distance_meters,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        status: estimate.is_stale ? 'stale' : 'ok',
        pickup_eta: estimate,
        unmapped_pickup_guidance: unmappedPickupGuidance,
        ble_scan_policy: bleScanPolicy,
        ...(pickupAnchorIsValid
          ? {
              pickup_anchor: {
                h3_cell: order.pickup_anchor_h3_cell,
                h3_resolution: pickupAnchorResolution,
                accuracy_meters: unmappedPickupGuidance.accuracy_meters,
              },
            }
          : {}),
        ...(hasPickupCues ? { pickup_cues: pickupCues } : {}),
        sms_summary: formatPickupEtaSms(estimate),
        base45_summary: encodePickupEtaBase45(estimate),
        ussd_summary: formatPickupEtaUssd(estimate),
      });
    } catch (error) {
      console.error('[telemetry] Failed to calculate authenticated pickup ETA:', error);
      res.status(500).json({
        status: 'error',
        message: 'Pickup ETA is temporarily unavailable.',
      });
    }
  },
);

export default router;
