import { HttpValidationError } from '../middleware/errorHandler';
import {
  EnterpriseContractService,
  type EnterpriseVehicleTier,
  type OrganizationTokenRedemption,
} from './EnterpriseContractService';
import {
  MileageTokenService,
  type MileageReservationInput,
  type MileageReservationResult,
  type MileageUsageInput,
  type MileageUsageResult,
} from './MileageTokenService';
import {
  PaymentGatewayService,
  type CashCommissionDebt,
  type PaymentIntent,
  type PaymentMethod,
  type PaymentPayerRole,
} from './PaymentGatewayService';

type MeteredMileageService = Pick<
  typeof MileageTokenService,
  'reserveMileage' | 'applyMileageUsage'
>;
type EnterpriseAllowanceService = Pick<
  EnterpriseContractService,
  'reserveContractAllowance' | 'settleContractAllowance'
>;

interface TripPaymentBaseInput {
  order_id: string;
  driver_id: string;
  gross_fare_minor: number;
  driver_share_bps: number;
  kona_commission_bps: number;
  idempotency_key: string;
}

export type AuthorizeTripPaymentInput =
  | (TripPaymentBaseInput & {
      payment_method: 'mpesa_stk' | 'mpesa_c2b';
      payment_intent_id: string;
      payer_id: string;
      payer_role: PaymentPayerRole;
    })
  | (TripPaymentBaseInput & {
      payment_method: 'enterprise_token';
      access_token: string;
      requested_units: number;
      vehicle_tier: EnterpriseVehicleTier;
    })
  | (TripPaymentBaseInput & {
      payment_method: 'prepaid_mileage';
      client_id: string;
      reserved_km: number | string;
    })
  | (TripPaymentBaseInput & {
      payment_method: 'cash';
    });

export interface TripPaymentAuthorization {
  payment_method: PaymentMethod;
  order_id: string;
  driver_id: string;
  gross_fare_minor: number;
  driver_share_bps: number;
  kona_commission_bps: number;
  driver_amount_minor: number;
  commission_minor: number;
  idempotency_key: string;
  payment_intent_id?: string;
  payer_id?: string;
  payer_role?: PaymentPayerRole;
  client_id?: string;
  requested_units?: number;
  vehicle_tier?: EnterpriseVehicleTier;
  reserved_km?: number | string;
  reservation?: OrganizationTokenRedemption | MileageReservationResult;
  verified_intent?: PaymentIntent;
}

export interface CompleteTripPaymentInput {
  actual_km?: number | string;
  settled_units?: number;
}

export interface TripPaymentCompletion {
  payment_method: PaymentMethod;
  status: 'settled' | 'completed';
  driver_amount_minor: number;
  commission_minor: number;
  settlement:
    | OrganizationTokenRedemption
    | MileageUsageResult
    | CashCommissionDebt
    | Record<string, unknown>;
}

export interface TripPaymentOrchestratorOptions {
  paymentGateway?: Pick<
    PaymentGatewayService,
    'getPaymentIntent' | 'recordCashTripCommissionDebt'
  >;
  enterpriseContractService?: EnterpriseAllowanceService;
  mileageService?: MeteredMileageService;
  onMpesaSettlement?: (input: {
    payment_intent: PaymentIntent;
    order_id: string;
    driver_id: string;
    gross_fare_minor: number;
    driver_amount_minor: number;
    commission_minor: number;
  }) => Promise<Record<string, unknown> | void>;
}

export class TripPaymentOrchestrator {
  private readonly paymentGateway: Pick<
    PaymentGatewayService,
    'getPaymentIntent' | 'recordCashTripCommissionDebt'
  >;
  private readonly enterpriseService: EnterpriseAllowanceService;
  private readonly mileageService: MeteredMileageService;
  private readonly onMpesaSettlement?: TripPaymentOrchestratorOptions['onMpesaSettlement'];

  constructor(options: TripPaymentOrchestratorOptions = {}) {
    this.paymentGateway = options.paymentGateway ?? new PaymentGatewayService();
    this.enterpriseService =
      options.enterpriseContractService ?? new EnterpriseContractService();
    this.mileageService = options.mileageService ?? {
      reserveMileage: (input: MileageReservationInput) =>
        MileageTokenService.reserveMileage(input),
      applyMileageUsage: (input: MileageUsageInput) =>
        MileageTokenService.applyMileageUsage(input),
    };
    this.onMpesaSettlement = options.onMpesaSettlement;
  }

  async authorizeTripPayment(
    input: AuthorizeTripPaymentInput,
  ): Promise<TripPaymentAuthorization> {
    const split = this.calculateSplit(input);
    const authorization: TripPaymentAuthorization = {
      payment_method: input.payment_method,
      order_id: input.order_id,
      driver_id: input.driver_id,
      gross_fare_minor: input.gross_fare_minor,
      driver_share_bps: input.driver_share_bps,
      kona_commission_bps: input.kona_commission_bps,
      driver_amount_minor: split.driver,
      commission_minor: split.commission,
      idempotency_key: input.idempotency_key,
    };

    switch (input.payment_method) {
      case 'mpesa_stk':
      case 'mpesa_c2b': {
        const intent = await this.paymentGateway.getPaymentIntent(
          input.payment_intent_id,
          input.payer_id,
          input.payer_role,
        );
        if (
          intent.payment_method !== input.payment_method ||
          intent.status !== 'succeeded' ||
          intent.amount_minor !== input.gross_fare_minor ||
          (intent.order_id !== null && intent.order_id !== input.order_id)
        ) {
          throw new HttpValidationError(
            409,
            'TRIP_PAYMENT_NOT_AUTHORIZED',
            'Payment intent does not authorize this trip.',
          );
        }
        return {
          ...authorization,
          payment_intent_id: intent.intent_id,
          payer_id: input.payer_id,
          payer_role: input.payer_role,
          verified_intent: intent,
        };
      }

      case 'enterprise_token': {
        const reservation = await this.enterpriseService.reserveContractAllowance({
          access_token: input.access_token,
          order_id: input.order_id,
          idempotency_key: input.idempotency_key,
          requested_units: input.requested_units,
          vehicle_tier: input.vehicle_tier,
        });
        return {
          ...authorization,
          requested_units: input.requested_units,
          vehicle_tier: input.vehicle_tier,
          reservation,
        };
      }

      case 'prepaid_mileage': {
        const reservation = await this.mileageService.reserveMileage({
          order_id: input.order_id,
          client_id: input.client_id,
          reserved_km: input.reserved_km,
          idempotency_key: input.idempotency_key,
        });
        return {
          ...authorization,
          client_id: input.client_id,
          reserved_km: input.reserved_km,
          reservation,
        };
      }

      case 'cash':
        return authorization;
    }
  }

  async completeTripPayment(
    authorization: TripPaymentAuthorization,
    completion: CompleteTripPaymentInput = {},
  ): Promise<TripPaymentCompletion> {
    switch (authorization.payment_method) {
      case 'mpesa_stk':
      case 'mpesa_c2b': {
        if (!authorization.payment_intent_id || !authorization.payer_id || !authorization.payer_role) {
          throw new HttpValidationError(
            400,
            'VALIDATION_ERROR',
            'M-Pesa trip authorization is incomplete.',
          );
        }
        const intent = await this.paymentGateway.getPaymentIntent(
          authorization.payment_intent_id,
          authorization.payer_id,
          authorization.payer_role,
        );
        if (
          intent.payment_method !== authorization.payment_method ||
          intent.status !== 'succeeded' ||
          intent.amount_minor !== authorization.gross_fare_minor
        ) {
          throw new HttpValidationError(
            409,
            'TRIP_PAYMENT_NOT_AUTHORIZED',
            'Payment intent is not settled for this trip.',
          );
        }
        const settlement = await this.onMpesaSettlement?.({
          payment_intent: intent,
          order_id: authorization.order_id,
          driver_id: authorization.driver_id,
          gross_fare_minor: authorization.gross_fare_minor,
          driver_amount_minor: authorization.driver_amount_minor,
          commission_minor: authorization.commission_minor,
        });
        return {
          payment_method: authorization.payment_method,
          status: 'settled',
          driver_amount_minor: authorization.driver_amount_minor,
          commission_minor: authorization.commission_minor,
          settlement: settlement ?? { payment_intent_id: intent.intent_id },
        };
      }

      case 'enterprise_token': {
        if (!authorization.requested_units) {
          throw new HttpValidationError(400, 'VALIDATION_ERROR', 'Enterprise reservation is missing.');
        }
        const settlement = await this.enterpriseService.settleContractAllowance({
          idempotency_key: authorization.idempotency_key,
          settled_units: completion.settled_units ?? authorization.requested_units,
        });
        return {
          payment_method: 'enterprise_token',
          status: 'settled',
          driver_amount_minor: authorization.driver_amount_minor,
          commission_minor: authorization.commission_minor,
          settlement,
        };
      }

      case 'prepaid_mileage': {
        if (!authorization.client_id || completion.actual_km === undefined) {
          throw new HttpValidationError(
            400,
            'VALIDATION_ERROR',
            'Mileage settlement requires client_id and actual_km.',
          );
        }
        const settlement = await this.mileageService.applyMileageUsage({
          order_id: authorization.order_id,
          client_id: authorization.client_id,
          driver_id: authorization.driver_id,
          actual_km: completion.actual_km,
          phase: 'complete',
          idempotency_key: `mileage-settle:${authorization.order_id}`,
        });
        return {
          payment_method: 'prepaid_mileage',
          status: 'settled',
          driver_amount_minor: authorization.driver_amount_minor,
          commission_minor: authorization.commission_minor,
          settlement,
        };
      }

      case 'cash': {
        const debt = await this.paymentGateway.recordCashTripCommissionDebt({
          driver_id: authorization.driver_id,
          order_id: authorization.order_id,
          gross_fare_minor: authorization.gross_fare_minor,
          commission_minor: authorization.commission_minor,
        });
        return {
          payment_method: 'cash',
          status: 'completed',
          driver_amount_minor: authorization.driver_amount_minor,
          commission_minor: authorization.commission_minor,
          settlement: debt,
        };
      }
    }
  }

  private calculateSplit(input: TripPaymentBaseInput): { driver: number; commission: number } {
    if (
      !Number.isSafeInteger(input.gross_fare_minor) ||
      input.gross_fare_minor <= 0 ||
      !Number.isInteger(input.driver_share_bps) ||
      !Number.isInteger(input.kona_commission_bps) ||
      input.driver_share_bps <= 0 ||
      input.kona_commission_bps <= 0 ||
      input.driver_share_bps + input.kona_commission_bps !== 10_000 ||
      !input.order_id ||
      !input.driver_id ||
      !input.idempotency_key.trim()
    ) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'Trip payment amount, split, and identifiers are invalid.',
      );
    }
    const driver = Math.floor(
      (input.gross_fare_minor * input.driver_share_bps) / 10_000,
    );
    const commission = input.gross_fare_minor - driver;
    if (driver <= 0 || commission <= 0) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'Trip fare must produce positive driver and platform shares.',
      );
    }
    return { driver, commission };
  }
}
