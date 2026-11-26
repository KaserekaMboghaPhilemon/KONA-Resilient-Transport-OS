import base45 from 'base45';
import {
  BLE_HOMING_THRESHOLD_METERS,
  DEFAULT_MAX_LOCATION_AGE_MS,
  DEFAULT_PREP_BUFFER_MINUTES,
  TERRAIN_SPEED_FACTORS,
  TERRAIN_TYPES,
  VEHICLE_NORMAL_SPEED_KMH,
  VEHICLE_TIERS,
  buildVehicleMatchedDispatchOffers,
  calculatePickupEta,
  calculatePreAcceptanceEstimate,
  encodePickupEtaBase45,
  filterEligibleDriversByVehicleTier,
  formatPickupEtaSms,
  formatPickupEtaUssd,
  type LocationSnapshot,
  type PickupEtaEstimate,
  type TerrainType,
  type VehicleTier,
} from '../DistanceEtaService';
import { decodeSMSToAction, encodeActionToSMS } from '../../utils/TelephonyBridge';

const NOW = 1_800_000_000_000;

function location(latitude: number, longitude: number, timestamp = NOW): LocationSnapshot {
  return { latitude, longitude, timestamp };
}

function pickupInput(
  driverLocation: LocationSnapshot,
  clientLocation: LocationSnapshot,
  vehicleTier: VehicleTier = 'Boda-Boda',
  terrainType: TerrainType = 'Paved',
) {
  return {
    driver_location: driverLocation,
    client_location: clientLocation,
    vehicle_tier: vehicleTier,
    terrain_type: terrainType,
    now: NOW,
  };
}

describe('DistanceEtaService', () => {
  describe('vehicle tiers and pre-acceptance estimates', () => {
    it.each(VEHICLE_TIERS)(
      'calculates a trip distance and tier estimate for %s',
      (vehicleTier) => {
        const estimate = calculatePreAcceptanceEstimate({
          pickup: location(0, 0),
          destination: location(0, 0.01),
          vehicle_tier: vehicleTier,
          terrain_type: 'Paved',
          now: NOW,
        });

        expect(estimate.is_stale).toBe(false);
        expect(estimate.vehicle_tier).toBe(vehicleTier);
        expect(estimate.trip_distance_meters).toBeGreaterThan(1000);
        expect(estimate.estimated_trip_eta_seconds).toBeGreaterThan(0);
      },
    );

    it.each(VEHICLE_TIERS)('filters eligible drivers to the requested %s tier', (requestedTier) => {
      const drivers = VEHICLE_TIERS.map((vehicle_tier, index) => ({
        driver_id: `driver-${index}`,
        vehicle_tier,
      }));

      expect(filterEligibleDriversByVehicleTier(drivers, requestedTier)).toEqual([
        {
          driver_id: `driver-${VEHICLE_TIERS.indexOf(requestedTier)}`,
          vehicle_tier: requestedTier,
        },
      ]);
    });

    it('attaches distance and class estimates only to matching dispatch offers', () => {
      const offers = buildVehicleMatchedDispatchOffers({
        eligible_drivers: [
          { driver_id: 'driver-boda', vehicle_tier: 'Boda-Boda' },
          { driver_id: 'driver-car', vehicle_tier: 'Small Car-Taxi' },
        ],
        pickup: location(0, 0),
        destination: location(0, 0.01),
        vehicle_tier: 'Boda-Boda',
        terrain_type: 'Paved',
        now: NOW,
        offer_payload: { offer_id: 'offer-1' },
      });

      expect(offers).toHaveLength(1);
      expect(offers[0]).toMatchObject({
        driver_id: 'driver-boda',
        payload: {
          offer_id: 'offer-1',
          estimated_vehicle_tier: 'Boda-Boda',
          distance_estimate_is_stale: false,
        },
      });
      expect(offers[0].payload.trip_distance_meters).toBeGreaterThan(1000);
      expect(offers[0].payload.estimated_trip_eta_seconds).toBeGreaterThan(0);
    });

    it('marks a missing-coordinate or H3-only pre-acceptance estimate stale', () => {
      const estimate = calculatePreAcceptanceEstimate({
        pickup: { h3_cell: '8928308280fffff' },
        destination: location(0, 0.01),
        vehicle_tier: 'Small Car-Taxi',
        terrain_type: 'Gravel',
        now: NOW,
      });

      expect(estimate).toMatchObject({
        trip_distance_meters: null,
        estimated_trip_eta_seconds: null,
        is_stale: true,
      });
    });
  });

  describe('terrain-adjusted live pickup ETA', () => {
    it.each(TERRAIN_TYPES)(
      'uses the %s terrain factor',
      (terrainType) => {
        const estimate = calculatePickupEta({
          ...pickupInput(location(0, 0), location(0, 0.01), 'Boda-Boda', terrainType),
          prep_buffer_minutes: 0,
        });
        const expectedSeconds = Math.ceil(
          (estimate.pickup_distance_meters! * 3.6) /
            (VEHICLE_NORMAL_SPEED_KMH['Boda-Boda'] *
              TERRAIN_SPEED_FACTORS[terrainType]),
        );

        expect(estimate.is_stale).toBe(false);
        expect(estimate.pickup_eta_seconds).toBe(expectedSeconds);
      },
    );

    it('uses a persisted terrain factor override when supplied', () => {
      const defaultEstimate = calculatePickupEta({
        ...pickupInput(location(0, 0), location(0, 0.01), 'Boda-Boda', 'Gravel'),
        prep_buffer_minutes: 0,
      });
      const overriddenEstimate = calculatePickupEta({
        ...pickupInput(location(0, 0), location(0, 0.01), 'Boda-Boda', 'Gravel'),
        terrain_factor: 0.5,
        prep_buffer_minutes: 0,
      });

      expect(overriddenEstimate.terrain_factor).toBe(0.5);
      expect(overriddenEstimate.pickup_eta_seconds).toBeGreaterThan(
        defaultEstimate.pickup_eta_seconds!,
      );
    });

    it.each(VEHICLE_TIERS)(
      'uses the normal speed for %s',
      (vehicleTier) => {
        const estimate = calculatePickupEta({
          ...pickupInput(location(0, 0), location(0, 0.01), vehicleTier),
          prep_buffer_minutes: 0,
        });
        const expectedSeconds = Math.ceil(
          (estimate.pickup_distance_meters! * 3.6) /
            VEHICLE_NORMAL_SPEED_KMH[vehicleTier],
        );

        expect(estimate.pickup_eta_seconds).toBe(expectedSeconds);
      },
    );
  });

  describe('50-meter BLE homing boundary', () => {
    function destinationLongitudeForMeters(meters: number): number {
      return (meters / 6_371_000) * (180 / Math.PI);
    }

    it('drops the prep buffer and enables BLE homing below 50 meters', () => {
      const estimate = calculatePickupEta({
        ...pickupInput(
          location(0, 0),
          location(0, destinationLongitudeForMeters(BLE_HOMING_THRESHOLD_METERS - 0.1)),
        ),
        prep_buffer_minutes: DEFAULT_PREP_BUFFER_MINUTES,
      });
      const withoutPrep = calculatePickupEta({
        ...pickupInput(
          location(0, 0),
          location(0, destinationLongitudeForMeters(BLE_HOMING_THRESHOLD_METERS - 0.1)),
        ),
        prep_buffer_minutes: 0,
      });

      expect(estimate.pickup_distance_meters).toBeLessThan(BLE_HOMING_THRESHOLD_METERS);
      expect(estimate.ble_homing_active).toBe(true);
      expect(estimate.pickup_eta_seconds).toBe(withoutPrep.pickup_eta_seconds);
    });

    it('retains the prep buffer and does not enable BLE homing at 50 meters', () => {
      const estimate = calculatePickupEta({
        ...pickupInput(
          location(0, 0),
          location(0, destinationLongitudeForMeters(BLE_HOMING_THRESHOLD_METERS)),
        ),
        prep_buffer_minutes: DEFAULT_PREP_BUFFER_MINUTES,
      });
      const withoutPrep = calculatePickupEta({
        ...pickupInput(
          location(0, 0),
          location(0, destinationLongitudeForMeters(BLE_HOMING_THRESHOLD_METERS)),
        ),
        prep_buffer_minutes: 0,
      });

      expect(estimate.pickup_distance_meters).toBeGreaterThanOrEqual(
        BLE_HOMING_THRESHOLD_METERS,
      );
      expect(estimate.ble_homing_active).toBe(false);
      expect(estimate.pickup_eta_seconds! - withoutPrep.pickup_eta_seconds!).toBe(
        DEFAULT_PREP_BUFFER_MINUTES * 60,
      );
    });
  });

  describe('stale and offline location handling', () => {
    it('returns stale with no live ETA when driver telemetry exceeds the max age', () => {
      const estimate = calculatePickupEta(
        pickupInput(location(0, 0, NOW - DEFAULT_MAX_LOCATION_AGE_MS - 1), location(0, 0.01)),
      );

      expect(estimate).toMatchObject({
        pickup_distance_meters: null,
        pickup_eta_seconds: null,
        is_stale: true,
        ble_homing_active: false,
      });
    });

    it('returns stale when the client location is missing or H3-only', () => {
      const estimate = calculatePickupEta(
        pickupInput(location(0, 0), { h3_cell: '8928308280fffff' }),
      );

      expect(estimate.is_stale).toBe(true);
      expect(estimate.pickup_distance_meters).toBeNull();
      expect(estimate.pickup_eta_seconds).toBeNull();
    });
  });

  describe('SMS/Base45 and USSD summaries', () => {
    const liveEstimate: PickupEtaEstimate = {
      vehicle_tier: 'Boda-Boda',
      terrain_type: 'Paved',
      terrain_factor: 1,
      pickup_distance_meters: 32,
      pickup_eta_seconds: 45,
      is_stale: false,
      ble_homing_active: true,
    };

    it('formats a compact SMS summary and its Base45 representation', () => {
      const sms = formatPickupEtaSms(liveEstimate);
      const encoded = encodePickupEtaBase45(liveEstimate);

      expect(sms).toBe('PICKUP 32M ETA 1M BLE HOMING');
      expect(base45.decode(encoded).toString('utf8')).toBe(sms);
      expect(encoded.length).toBeLessThan(160);
    });

    it('formats a concise USSD summary', () => {
      expect(formatPickupEtaUssd(liveEstimate)).toBe('32M - ETA 1M - BLE HOMING');
    });

    it('renders stale estimates explicitly in both low-bandwidth summaries', () => {
      const stale: PickupEtaEstimate = {
        ...liveEstimate,
        pickup_distance_meters: null,
        pickup_eta_seconds: null,
        is_stale: true,
        ble_homing_active: false,
      };

      expect(formatPickupEtaSms(stale)).toBe('PICKUP GPS STALE ETA N/A');
      expect(formatPickupEtaUssd(stale)).toBe('GPS STALE - ETA N/A');
    });

    it('keeps the legacy dispatch response SMS envelope unchanged', () => {
      const encoded = encodeActionToSMS(
        '123e4567-e89b-42d3-a456-426614174001',
        'dispatch_offer_response',
        { accepted: true, bid_amount_minor: 3500 },
      );

      expect(encoded.length).toBeLessThanOrEqual(160);
      expect(decodeSMSToAction(encoded)).toEqual({
        order_id: '123e4567-e89b-42d3-a456-426614174001',
        action_type: 'dispatch_offer_response',
        payload: { accepted: true, bid_amount_minor: 3500 },
      });
    });
  });
});
