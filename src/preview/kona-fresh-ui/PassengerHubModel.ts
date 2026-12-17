import type {
  AuthIdentity,
  PassengerBookingRequest,
  PassengerFleetTier,
  PassengerOrder,
  PassengerOrderMode,
  PassengerOrderStatus,
  PassengerTerrain,
  PickupEtaResponse,
} from "../../client/types";

export type PassengerHubVehicle =
  | "Boda-Boda"
  | "Small Car-Taxi"
  | "Minibus/Bus"
  | "Cargo-Lorry";
export type PassengerHubTerrain = "Paved" | "Gravel" | "Mud track";
export type PassengerHubMode = "Normal" | "Emergency";

export interface PassengerHubRouteInput {
  label: string;
  latitude: string;
  longitude: string;
}

export interface PassengerHubBookingInput {
  pickup: PassengerHubRouteInput;
  destination: PassengerHubRouteInput;
  vehicle: PassengerHubVehicle;
  terrain: PassengerHubTerrain;
  mode: PassengerHubMode;
}

export interface QueuedPassengerBooking {
  booking: PassengerBookingRequest;
  idempotencyKey: string;
}

const VEHICLE_TIER: Record<PassengerHubVehicle, PassengerFleetTier> = {
  "Boda-Boda": "BODA_BODA",
  "Small Car-Taxi": "SMALL_CAR_TAXI",
  "Minibus/Bus": "MINIBUS_BUS",
  "Cargo-Lorry": "CARGO_LORRY",
};

const TERRAIN: Record<PassengerHubTerrain, PassengerTerrain> = {
  Paved: "PAVED",
  Gravel: "GRAVEL",
  "Mud track": "MUD_TRACK",
};

const ORDER_MODE: Record<PassengerHubMode, PassengerOrderMode> = {
  Normal: "NORMAL",
  Emergency: "EMERGENCY",
};

const ORDER_STATUSES: readonly PassengerOrderStatus[] = [
  "pending_payment",
  "escrow_locked",
  "awaiting_driver",
  "assigned",
  "en_route_pickup",
  "in_trip",
  "completed",
  "settled",
  "cancelled",
  "expired",
  "reversed",
];
const ORDER_LIFECYCLE_STEPS = [
  { status: "pending_payment", label: "Payment pending" },
  { status: "escrow_locked", label: "Payment secured" },
  { status: "awaiting_driver", label: "Awaiting driver" },
  { status: "assigned", label: "Driver assigned" },
  { status: "en_route_pickup", label: "Driver en route" },
  { status: "in_trip", label: "Journey in progress" },
  { status: "completed", label: "Trip completed" },
] as const satisfies readonly {
  status: PassengerOrderStatus;
  label: string;
}[];

const VEHICLE_TIERS = Object.values(VEHICLE_TIER);
const TERRAIN_TYPES = Object.values(TERRAIN);
const ORDER_MODES = Object.values(ORDER_MODE);

export function buildPassengerBooking(
  input: PassengerHubBookingInput,
): PassengerBookingRequest {
  return {
    pickup: toRoutePoint(input.pickup, "Pickup"),
    destination: toRoutePoint(input.destination, "Destination"),
    vehicle_tier: VEHICLE_TIER[input.vehicle],
    terrain_type: TERRAIN[input.terrain],
    order_mode: ORDER_MODE[input.mode],
  };
}

export function canRequestPassengerOrder(
  identity: AuthIdentity | null,
): boolean {
  return identity?.role === "client";
}

export function isPassengerOrder(value: unknown): value is PassengerOrder {
  if (!isRecord(value)) return false;
  const fare = value.fare;
  return (
    typeof value.order_id === "string" &&
    isOrderStatus(value.status) &&
    (typeof value.active_driver_id === "string" ||
      value.active_driver_id === null) &&
    typeof value.pickup_label === "string" &&
    typeof value.destination_label === "string" &&
    isPassengerFleetTier(value.vehicle_tier) &&
    isPassengerTerrain(value.terrain_type) &&
    isPassengerOrderMode(value.order_mode) &&
    isFiniteNumber(value.trip_distance_meters) &&
    value.trip_distance_meters >= 0 &&
    isFiniteNumber(value.estimated_trip_eta_seconds) &&
    value.estimated_trip_eta_seconds >= 0 &&
    isRecord(fare) &&
    typeof fare.currency === "string" &&
    isFiniteNumber(fare.base_minor) &&
    isFiniteNumber(fare.terrain_adjustment_minor) &&
    isFiniteNumber(fare.total_minor) &&
    typeof value.created_at === "string"
  );
}

export function isActivePassengerOrder(order: PassengerOrder): boolean {
  return !(
    order.status === "completed" ||
    order.status === "settled" ||
    order.status === "cancelled" ||
    order.status === "expired" ||
    order.status === "reversed"
  );
}

export function canCancelPassengerOrder(status: PassengerOrderStatus): boolean {
  return ![
    "in_trip",
    "completed",
    "settled",
    "cancelled",
    "expired",
    "reversed",
  ].includes(status);
}

export function getPassengerOrderProgress(status: PassengerOrderStatus): {
  terminalLabel: string | null;
  steps: { label: string; state: "reached" | "current" | "next" }[];
} {
  if (status === "cancelled" || status === "expired" || status === "reversed") {
    return {
      terminalLabel: `Order ${status}`,
      steps: [],
    };
  }
  const progressStatus = status === "settled" ? "completed" : status;
  const currentIndex = ORDER_LIFECYCLE_STEPS.findIndex(
    (step) => step.status === progressStatus,
  );
  return {
    terminalLabel: null,
    steps: ORDER_LIFECYCLE_STEPS.map((step, index) => ({
      label: step.label,
      state:
        index < currentIndex
          ? "reached"
          : index === currentIndex
            ? "current"
            : "next",
    })),
  };
}

export function isPickupEtaResponse(value: unknown): value is PickupEtaResponse {
  if (!isRecord(value) || !isRecord(value.pickup_eta)) return false;
  const pickupEta = value.pickup_eta;
  return (
    (value.status === "ok" ||
      value.status === "stale" ||
      value.status === "unavailable") &&
    (pickupEta.vehicle_tier === null ||
      (typeof pickupEta.vehicle_tier === "string" &&
        [
          "Boda-Boda",
          "Small Car-Taxi",
          "Minibus/Bus",
          "Cargo-Lorry",
        ].includes(pickupEta.vehicle_tier))) &&
    (pickupEta.terrain_type === null ||
      (typeof pickupEta.terrain_type === "string" &&
        ["Paved", "Gravel", "Mud Track"].includes(pickupEta.terrain_type))) &&
    (pickupEta.terrain_factor === null ||
      isFiniteNumber(pickupEta.terrain_factor)) &&
    (pickupEta.pickup_distance_meters === null ||
      isFiniteNumber(pickupEta.pickup_distance_meters)) &&
    (pickupEta.pickup_eta_seconds === null ||
      isFiniteNumber(pickupEta.pickup_eta_seconds)) &&
    typeof pickupEta.is_stale === "boolean" &&
    typeof pickupEta.ble_homing_active === "boolean" &&
    typeof value.sms_summary === "string" &&
    typeof value.base45_summary === "string" &&
    typeof value.ussd_summary === "string"
  );
}

export function readQueuedPassengerBooking(
  body: unknown,
  idempotencyKey: string,
): QueuedPassengerBooking | null {
  if (
    !isRecord(body) ||
    body.action_type !== "CREATE_TRIP" ||
    !isRecord(body.payload)
  ) {
    return null;
  }
  const payload = body.payload;
  if (
    !isRoutePoint(payload.pickup) ||
    !isRoutePoint(payload.destination) ||
    !isPassengerFleetTier(payload.vehicle_tier) ||
    !isPassengerTerrain(payload.terrain_type) ||
    !isPassengerOrderMode(payload.order_mode) ||
    !/^[A-Za-z0-9._~-]{16,128}$/.test(idempotencyKey)
  ) {
    return null;
  }
  return {
    booking: {
      pickup: payload.pickup,
      destination: payload.destination,
      vehicle_tier: payload.vehicle_tier,
      terrain_type: payload.terrain_type,
      order_mode: payload.order_mode,
    },
    idempotencyKey,
  };
}

function toRoutePoint(
  input: PassengerHubRouteInput,
  fieldName: string,
): PassengerBookingRequest["pickup"] {
  const label = input.label.trim();
  const latitude = parseCoordinate(input.latitude);
  const longitude = parseCoordinate(input.longitude);
  if (!label || label.length > 160) {
    throw new TypeError(`${fieldName} landmark must be 1–160 characters.`);
  }
  if (
    latitude === null ||
    longitude === null ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new TypeError(`${fieldName} coordinates are invalid.`);
  }
  return { label, latitude, longitude };
}

function parseCoordinate(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isOrderStatus(value: unknown): value is PassengerOrderStatus {
  return (
    typeof value === "string" &&
    ORDER_STATUSES.some((status) => status === value)
  );
}

function isPassengerFleetTier(
  value: unknown,
): value is PassengerFleetTier {
  return (
    typeof value === "string" &&
    VEHICLE_TIERS.some((tier) => tier === value)
  );
}

function isPassengerTerrain(value: unknown): value is PassengerTerrain {
  return (
    typeof value === "string" &&
    TERRAIN_TYPES.some((terrain) => terrain === value)
  );
}

function isPassengerOrderMode(value: unknown): value is PassengerOrderMode {
  return (
    typeof value === "string" &&
    ORDER_MODES.some((mode) => mode === value)
  );
}

function isRoutePoint(
  value: unknown,
): value is PassengerBookingRequest["pickup"] {
  if (!isRecord(value)) return false;
  return (
    typeof value.label === "string" &&
    value.label.trim().length > 0 &&
    value.label.length <= 160 &&
    isFiniteNumber(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    isFiniteNumber(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
