import {
  buildPassengerBooking,
  canCancelPassengerOrder,
  canRequestPassengerOrder,
  getPassengerOrderProgress,
  isActivePassengerOrder,
  isPassengerOrder,
  isPickupEtaResponse,
  readQueuedPassengerBooking,
} from "../../src/preview/kona-fresh-ui/PassengerHubModel";
import type { PassengerOrder } from "../../src/client/types";

const validOrder: PassengerOrder = {
  order_id: "123e4567-e89b-42d3-a456-426614174000",
  status: "awaiting_driver",
  active_driver_id: null,
  pickup_label: "Kibera Stage 42",
  destination_label: "KNH",
  vehicle_tier: "BODA_BODA",
  terrain_type: "PAVED",
  order_mode: "NORMAL",
  trip_distance_meters: 4_800,
  estimated_trip_eta_seconds: 840,
  fare: {
    currency: "KES",
    base_minor: 23_000,
    terrain_adjustment_minor: 5_000,
    total_minor: 28_000,
  },
  created_at: "2026-12-17T10:00:00.000Z",
};

describe("PassengerHubModel", () => {
  it("maps reviewed route input to the backend booking contract", () => {
    expect(
      buildPassengerBooking({
        pickup: {
          label: " Kibera Stage 42 ",
          latitude: "-1.3127",
          longitude: "36.7885",
        },
        destination: {
          label: "KNH",
          latitude: "-1.3013",
          longitude: "36.807",
        },
        vehicle: "Small Car-Taxi",
        terrain: "Gravel",
        mode: "Emergency",
      }),
    ).toEqual({
      pickup: {
        label: "Kibera Stage 42",
        latitude: -1.3127,
        longitude: 36.7885,
      },
      destination: { label: "KNH", latitude: -1.3013, longitude: 36.807 },
      vehicle_tier: "SMALL_CAR_TAXI",
      terrain_type: "GRAVEL",
      order_mode: "EMERGENCY",
    });
  });

  it("rejects malformed or out-of-range coordinates before a quote request", () => {
    expect(() =>
      buildPassengerBooking({
        pickup: { label: "Pickup", latitude: "91", longitude: "36" },
        destination: { label: "Destination", latitude: "-1", longitude: "36" },
        vehicle: "Boda-Boda",
        terrain: "Paved",
        mode: "Normal",
      }),
    ).toThrow("Pickup coordinates are invalid.");
  });

  it("allows persistent orders only for a client identity", () => {
    expect(
      canRequestPassengerOrder({
        userId: "guest-1",
        role: "guest",
        deviceId: "device-1",
        familyId: "family-1",
        jti: "jti-1",
      }),
    ).toBe(false);
    expect(
      canRequestPassengerOrder({
        userId: "client-1",
        role: "client",
        deviceId: "device-1",
        familyId: "family-1",
        jti: "jti-2",
      }),
    ).toBe(true);
  });

  it("validates cached orders and queued replay bodies without trusting arbitrary data", () => {
    expect(isPassengerOrder(validOrder)).toBe(true);
    expect(isPassengerOrder({ ...validOrder, status: "dispatching" })).toBe(false);

    const queued = readQueuedPassengerBooking(
      {
        action_type: "CREATE_TRIP",
        payload: {
          pickup: { label: "A", latitude: 1, longitude: 2 },
          destination: { label: "B", latitude: 3, longitude: 4 },
          vehicle_tier: "BODA_BODA",
          terrain_type: "PAVED",
          order_mode: "NORMAL",
        },
      },
      "idempotency-key-123456",
    );
    expect(queued?.idempotencyKey).toBe("idempotency-key-123456");
    expect(
      readQueuedPassengerBooking(
        { action_type: "CREATE_TRIP", payload: {} },
        "idempotency-key-123456",
      ),
    ).toBeNull();
    expect(
      readQueuedPassengerBooking(
        {
          action_type: "CREATE_TRIP",
          payload: {
            pickup: { label: "A", latitude: 91, longitude: 2 },
            destination: { label: "B", latitude: 3, longitude: 4 },
            vehicle_tier: "BODA_BODA",
            terrain_type: "PAVED",
            order_mode: "NORMAL",
          },
        },
        "idempotency-key-123456",
      ),
    ).toBeNull();
  });

  it("keeps terminal orders out of active-trip polling", () => {
    expect(isActivePassengerOrder(validOrder)).toBe(true);
    expect(
      isActivePassengerOrder({ ...validOrder, status: "completed" }),
    ).toBe(false);
  });

  it("derives a lifecycle highlight from the server status without inventing event timestamps", () => {
    const progress = getPassengerOrderProgress("en_route_pickup");
    expect(progress.terminalLabel).toBeNull();
    expect(progress.steps.find((step) => step.state === "current")?.label).toBe(
      "Driver en route",
    );
    expect(getPassengerOrderProgress("cancelled")).toEqual({
      terminalLabel: "Order cancelled",
      steps: [],
    });
  });

  it("allows cancellation only before the ride is in progress or terminal", () => {
    expect(canCancelPassengerOrder("awaiting_driver")).toBe(true);
    expect(canCancelPassengerOrder("in_trip")).toBe(false);
    expect(canCancelPassengerOrder("completed")).toBe(false);
    expect(canCancelPassengerOrder("cancelled")).toBe(false);
  });

  it("validates cached pickup ETA snapshots before displaying them", () => {
    const eta = {
      status: "stale",
      pickup_eta: {
        vehicle_tier: "Boda-Boda",
        terrain_type: "Paved",
        terrain_factor: 1,
        pickup_distance_meters: null,
        pickup_eta_seconds: null,
        is_stale: true,
        ble_homing_active: false,
      },
      sms_summary: "PICKUP GPS STALE ETA N/A",
      base45_summary: "",
      ussd_summary: "GPS STALE - ETA N/A",
    };
    expect(isPickupEtaResponse(eta)).toBe(true);
    expect(
      isPickupEtaResponse({
        ...eta,
        pickup_eta: { ...eta.pickup_eta, pickup_eta_seconds: Number.NaN },
      }),
    ).toBe(false);
  });
});
