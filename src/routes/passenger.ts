import { Router, type Request } from 'express';
import { authorizeRole, type KonaRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';
import {
  PassengerBookingService,
  type PassengerBookingInput,
  type PassengerFleetTier,
  type PassengerOrderMode,
  type PassengerTerrain,
} from '../services/PassengerBookingService';

const QUOTE_ROLES = ['client', 'guest'] as const;
const CLIENT_ROLE = ['client'] as const;
const FLEET_TIERS = [
  'BODA_BODA',
  'SMALL_CAR_TAXI',
  'MINIBUS_BUS',
  'CARGO_LORRY',
] as const;
const TERRAIN_TYPES = ['PAVED', 'GRAVEL', 'MUD_TRACK'] as const;
const ORDER_MODES = ['NORMAL', 'EMERGENCY'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requestBody(request: Request): Record<string, unknown> {
  if (!isRecord(request.body)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'A JSON request body is required.', {
      field: 'body',
    });
  }
  return request.body;
}

function identity(request: Request): { id: string; role: KonaRole } {
  if (!request.authIdentity) {
    throw new HttpValidationError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.');
  }
  return {
    id: requireUuid(request.authIdentity.userId, 'userId'),
    role: requireEnum(request.authIdentity.role, 'role', [
      'client',
      'driver',
      'guest',
      'admin',
      'operator',
    ] as const),
  };
}

function routePoint(value: unknown, field: string): PassengerBookingInput['pickup'] {
  if (!isRecord(value)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', `${field} must be an object.`, {
      field,
    });
  }
  const label = requireNonEmptyString(value.label, `${field}.label`);
  const latitude = value.latitude;
  const longitude = value.longitude;
  if (
    label.length > 160 ||
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must include a label (up to 160 characters) and valid coordinates.`,
      { field },
    );
  }
  return { label, latitude, longitude };
}

function bookingInput(value: unknown): PassengerBookingInput {
  if (!isRecord(value)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'A passenger booking object is required.');
  }
  return {
    pickup: routePoint(value.pickup, 'pickup'),
    destination: routePoint(value.destination, 'destination'),
    vehicle_tier: requireEnum(value.vehicle_tier, 'vehicle_tier', FLEET_TIERS) as PassengerFleetTier,
    terrain_type: requireEnum(value.terrain_type, 'terrain_type', TERRAIN_TYPES) as PassengerTerrain,
    order_mode: requireEnum(value.order_mode, 'order_mode', ORDER_MODES) as PassengerOrderMode,
  };
}

export interface PassengerRouterOptions {
  service?: Pick<
    PassengerBookingService,
    'createQuote' | 'createOrder' | 'getOrder' | 'cancelOrder'
  >;
}

export function createPassengerRouter(
  options: PassengerRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new PassengerBookingService();

  router.post('/quotes', authorizeRole({ allowedRoles: QUOTE_ROLES }), (request, response) => {
    const actor = identity(request);
    const quote = service.createQuote(bookingInput(requestBody(request)));
    response.status(200).json({ status: 'ok', quote, requested_by_role: actor.role });
  });

  router.post('/orders', authorizeRole({ allowedRoles: CLIENT_ROLE }), async (request, response) => {
    const actor = identity(request);
    const idempotencyKey = requireNonEmptyString(
      request.header('Idempotency-Key'),
      'Idempotency-Key',
    );
    if (idempotencyKey.length > 128) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'Idempotency-Key must not exceed 128 characters.',
        { field: 'Idempotency-Key' },
      );
    }
    const body = requestBody(request);
    if (body.action_type !== undefined && body.action_type !== 'CREATE_TRIP') {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'action_type must be CREATE_TRIP when provided.',
        { field: 'action_type' },
      );
    }
    const order = await service.createOrder(
      actor.id,
      idempotencyKey,
      bookingInput(body.payload ?? body),
    );
    response.status(201).json({ status: 'ok', order });
  });

  router.get('/orders/:orderId', authorizeRole({ allowedRoles: CLIENT_ROLE }), async (request, response) => {
    const actor = identity(request);
    const order = await service.getOrder(
      actor.id,
      requireUuid(request.params.orderId, 'orderId'),
    );
    response.status(200).json({ status: 'ok', order });
  });

  router.post(
    '/orders/:orderId/cancel',
    authorizeRole({ allowedRoles: CLIENT_ROLE }),
    async (request, response) => {
      const actor = identity(request);
      const order = await service.cancelOrder(
        actor.id,
        requireUuid(request.params.orderId, 'orderId'),
      );
      response.status(200).json({ status: 'ok', order });
    },
  );

  return router;
}

const passengerRouter = createPassengerRouter();
export default passengerRouter;
