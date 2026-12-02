import {
  InMemoryPaymentGatewayStore,
  PaymentGatewayService,
} from '../PaymentGatewayService';
import {
  MpesaDarajaClient,
  type MpesaDarajaConfig,
  type MpesaHttpResponse,
} from '../MpesaDarajaClient';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const NOW = new Date('2026-12-02T10:00:00.000Z');

const config: MpesaDarajaConfig = {
  environment: 'sandbox',
  consumerKey: 'consumer-key',
  consumerSecret: 'consumer-secret',
  shortcode: '174379',
  passkey: 'pass-key',
  callbackBaseUrl: 'https://kona.example.test',
  webhookSecret: 'test-secret',
};

function response(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  };
}

function stkResult(suffix: string) {
  return {
    checkout_request_id: `ws_CO_${suffix}`,
    merchant_request_id: `mr_${suffix}`,
  };
}

function createService(options: {
  initiateStkPush?: jest.Mock;
  queryStkPushStatus?: jest.Mock;
  initiateB2cPayout?: jest.Mock;
  onSuccessfulPayment?: jest.Mock;
  beforeDriverPayout?: jest.Mock;
  releaseDriverPayoutHold?: jest.Mock;
  onPaymentRefund?: jest.Mock;
} = {}) {
  let payoutSequence = 0;
  return new PaymentGatewayService({
    store: new InMemoryPaymentGatewayStore(),
    darajaClient: {
      initiateStkPush: options.initiateStkPush ?? jest.fn().mockResolvedValue(stkResult('one')),
      queryStkPushStatus:
        options.queryStkPushStatus ?? jest.fn().mockResolvedValue({ ResultCode: '0' }),
      initiateB2cPayout:
        options.initiateB2cPayout ??
        jest.fn(async () => {
          payoutSequence += 1;
          return {
            originator_conversation_id: `originator-${payoutSequence}`,
            conversation_id: `conversation-${payoutSequence}`,
            raw: {},
          };
        }),
    },
    onSuccessfulPayment: options.onSuccessfulPayment,
    beforeDriverPayout: options.beforeDriverPayout,
    releaseDriverPayoutHold: options.releaseDriverPayoutHold,
    onPaymentRefund: options.onPaymentRefund,
    clock: () => new Date(NOW),
  });
}

function stkInput(idempotencyKey: string) {
  return {
    idempotency_key: idempotencyKey,
    purpose: 'trip_fare' as const,
    payer_id: CLIENT_ID,
    payer_role: 'client' as const,
    payer_phone_e164: '+254712345678',
    amount_minor: 150,
  };
}

describe('MpesaDarajaClient', () => {
  it('caches OAuth tokens and refreshes with a 60-second expiry safety margin', async () => {
    let now = NOW.getTime();
    let tokenSequence = 0;
    const transport = jest.fn(async (_url: string, init?: RequestInit): Promise<MpesaHttpResponse> => {
      if (init?.method === 'GET') {
        tokenSequence += 1;
        return response({ access_token: `token-${tokenSequence}`, expires_in: 120 });
      }
      return response({
        ResponseCode: '0',
        CheckoutRequestID: `checkout-${tokenSequence}`,
        MerchantRequestID: `merchant-${tokenSequence}`,
      });
    });
    const client = new MpesaDarajaClient({
      config,
      transport,
      clock: () => now,
    });

    await client.initiateStkPush({
      phone_e164: '+254712345678',
      amount_minor: 15,
      account_reference: 'KONA12345678',
      transaction_desc: 'Trip fare',
    });
    await client.queryStkPushStatus('checkout-1');
    expect(transport).toHaveBeenCalledTimes(3);

    now += 60_001;
    await client.queryStkPushStatus('checkout-1');
    expect(transport).toHaveBeenCalledTimes(5);
    expect(transport.mock.calls.filter(([, init]) => init?.method === 'GET')).toHaveLength(2);
  });

  it('switches endpoints by environment and refuses blocked callback URLs', async () => {
    const transport = jest.fn(async (_url: string, _init?: RequestInit): Promise<MpesaHttpResponse> =>
      response({ access_token: 'token', expires_in: 3600 }),
    );
    const productionClient = new MpesaDarajaClient({
      config: { ...config, environment: 'production' },
      transport,
    });
    await productionClient.registerC2bUrls().catch(() => undefined);
    expect(transport).toHaveBeenCalledWith(
      'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',
      expect.any(Object),
    );

    const blockedClient = new MpesaDarajaClient({
      config: { ...config, callbackBaseUrl: 'https://safaricom.example.test' },
      transport,
    });
    await expect(
      blockedClient.initiateStkPush({
        phone_e164: '+254712345678',
        amount_minor: 10,
        account_reference: 'KONA12345678',
        transaction_desc: 'Test',
      }),
    ).rejects.toThrow('blocked provider substring');
  });

  it('submits B2C payout requests with configured credentials and callback URLs', async () => {
    const transport = jest.fn(async (_url: string, init?: RequestInit): Promise<MpesaHttpResponse> => {
      if (init?.method === 'GET') {
        return response({ access_token: 'b2c-token', expires_in: 3600 });
      }
      return response({
        OriginatorConversationID: 'originator-1',
        ConversationID: 'conversation-1',
        ResponseDescription: 'Accepted',
      });
    });
    const client = new MpesaDarajaClient({
      config: {
        ...config,
        b2cInitiatorName: 'kona-initiator',
        b2cSecurityCredential: 'encrypted-credential',
        b2cResultUrl: 'https://kona.example.test/api/v1/payments/callbacks/b2c/result',
        b2cTimeoutUrl: 'https://kona.example.test/api/v1/payments/callbacks/b2c/timeout',
        b2cQueueTimeoutUrl: 'https://kona.example.test/api/v1/payments/callbacks/b2c/timeout',
      },
      transport,
    });

    await expect(
      client.initiateB2cPayout({
        phone_e164: '+254712345678',
        amount_minor: 1200,
        command_id: 'BusinessPayment',
        remarks: 'Driver payout',
      }),
    ).resolves.toMatchObject({
      originator_conversation_id: 'originator-1',
      conversation_id: 'conversation-1',
    });
    expect(transport).toHaveBeenLastCalledWith(
      'https://sandbox.safaricom.co.ke/mpesa/b2c/v3/paymentrequest',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"SecurityCredential":"encrypted-credential"'),
      }),
    );
  });
});

describe('PaymentGatewayService', () => {
  it('creates STK intents once per idempotency key and rejects key reuse with a changed payload', async () => {
    const initiateStkPush = jest.fn().mockResolvedValue(stkResult('one'));
    const service = createService({ initiateStkPush });

    const first = await service.createStkPaymentIntent(stkInput('checkout-1'));
    const replay = await service.createStkPaymentIntent(stkInput('checkout-1'));

    expect(first.intent_id).toBe(replay.intent_id);
    expect(first).toMatchObject({
      payment_method: 'mpesa_stk',
      status: 'pending_provider',
      checkout_request_id: 'ws_CO_one',
      merchant_request_id: 'mr_one',
      amount_minor: 150,
    });
    expect(initiateStkPush).toHaveBeenCalledTimes(1);
    await expect(
      service.createStkPaymentIntent({
        ...stkInput('checkout-1'),
        amount_minor: 151,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('deduplicates success callbacks, runs settlement once, and maps cancelled and failed codes', async () => {
    let index = 0;
    const initiateStkPush = jest.fn(async () => {
      index += 1;
      return stkResult(String(index));
    });
    const onSuccessfulPayment = jest.fn().mockResolvedValue(undefined);
    const service = createService({ initiateStkPush, onSuccessfulPayment });

    const successful = await service.createStkPaymentIntent(stkInput('success'));
    const successCallback = {
      checkout_request_id: successful.checkout_request_id!,
      result_code: 0,
      result_desc: 'Success',
      provider_receipt_number: 'QAB1234567',
      raw_payload: { ResultCode: 0 },
    };
    const first = await service.processStkCallback(successCallback);
    const duplicate = await service.processStkCallback(successCallback);
    expect(first.intent?.status).toBe('succeeded');
    expect(duplicate.duplicate).toBe(true);
    expect(onSuccessfulPayment).toHaveBeenCalledTimes(1);

    const cancelled = await service.createStkPaymentIntent(stkInput('cancelled'));
    const cancelledResult = await service.processStkCallback({
      checkout_request_id: cancelled.checkout_request_id!,
      result_code: 1032,
      raw_payload: { ResultCode: 1032 },
    });
    expect(cancelledResult.intent?.status).toBe('cancelled');

    const failed = await service.createStkPaymentIntent(stkInput('failed'));
    const failedResult = await service.processStkCallback({
      checkout_request_id: failed.checkout_request_id!,
      result_code: 2001,
      raw_payload: { ResultCode: 2001 },
    });
    expect(failedResult.intent?.status).toBe('failed');
  });

  it('reconciles pending STK intents from query results', async () => {
    const queryStkPushStatus = jest.fn().mockResolvedValue({
      ResultCode: '0',
      ResultDesc: 'The service request is processed successfully.',
      MpesaReceiptNumber: 'QAB7654321',
    });
    const onSuccessfulPayment = jest.fn().mockResolvedValue(undefined);
    const service = createService({ queryStkPushStatus, onSuccessfulPayment });
    const intent = await service.createStkPaymentIntent(stkInput('reconcile'));

    const reconciled = await service.reconcilePendingStkIntent(intent.intent_id);
    expect(queryStkPushStatus).toHaveBeenCalledWith(intent.checkout_request_id);
    expect(reconciled).toMatchObject({
      status: 'succeeded',
      provider_receipt_number: 'QAB7654321',
    });
    expect(onSuccessfulPayment).toHaveBeenCalledTimes(1);
  });

  it('validates and confirms C2B using account reference when the MSISDN is masked', async () => {
    const onSuccessfulPayment = jest.fn().mockResolvedValue(undefined);
    const service = createService({ onSuccessfulPayment });
    const intent = await service.createC2bPaymentIntent({
      idempotency_key: 'c2b-key',
      purpose: 'wallet_topup',
      payer_id: CLIENT_ID,
      payer_role: 'client',
      amount_minor: 250,
    });
    const transaction = {
      trans_id: 'C2B-RECEIPT-1',
      trans_amount: '250',
      bill_ref_number: intent.account_reference,
      msisdn: '2547****5678',
      raw_payload: { BillRefNumber: intent.account_reference },
    };

    expect(await service.validateC2bTransaction(transaction)).toEqual({
      ResultCode: '0',
      ResultDesc: 'Accepted',
    });
    expect(await service.confirmC2bTransaction(transaction)).toEqual({
      ResultCode: '0',
      ResultDesc: 'Accepted',
    });
    expect(await service.confirmC2bTransaction(transaction)).toEqual({
      ResultCode: '0',
      ResultDesc: 'Accepted',
    });
    expect(onSuccessfulPayment).toHaveBeenCalledTimes(1);

    expect(
      await service.validateC2bTransaction({
        ...transaction,
        trans_id: 'C2B-RECEIPT-2',
        trans_amount: '0',
      }),
    ).toMatchObject({ ResultCode: 'C2B00013' });
  });

  it('initiates B2C payouts idempotently and releases a failed payout hold once', async () => {
    const initiateB2cPayout = jest.fn().mockResolvedValue({
      originator_conversation_id: 'originator-payout-1',
      conversation_id: 'conversation-payout-1',
    });
    const beforeDriverPayout = jest.fn().mockResolvedValue(undefined);
    const releaseDriverPayoutHold = jest.fn().mockResolvedValue(undefined);
    const service = createService({
      initiateB2cPayout,
      beforeDriverPayout,
      releaseDriverPayoutHold,
    });
    const input = {
      idempotency_key: 'payout-key-1',
      driver_id: '123e4567-e89b-42d3-a456-426614174001',
      phone_e164: '+254712345678',
      amount_minor: 1200,
    };

    const payout = await service.requestDriverPayout(input);
    const replay = await service.requestDriverPayout(input);
    expect(payout).toMatchObject({
      status: 'pending_provider',
      originator_conversation_id: 'originator-payout-1',
      conversation_id: 'conversation-payout-1',
    });
    expect(replay.payout_id).toBe(payout.payout_id);
    expect(initiateB2cPayout).toHaveBeenCalledTimes(1);
    expect(beforeDriverPayout).toHaveBeenCalledTimes(1);

    const callback = {
      originator_conversation_id: 'originator-payout-1',
      result_code: 1,
      result_desc: 'Rejected',
    };
    const first = await service.processB2cResultCallback(callback);
    const duplicate = await service.processB2cResultCallback(callback);
    expect(first?.status).toBe('failed');
    expect(duplicate?.status).toBe('failed');
    expect(releaseDriverPayoutHold).toHaveBeenCalledTimes(1);
  });

  it('marks successful payouts and releases holds on timeout callbacks', async () => {
    const releaseDriverPayoutHold = jest.fn().mockResolvedValue(undefined);
    const service = createService({ releaseDriverPayoutHold });
    const successful = await service.requestDriverPayout({
      idempotency_key: 'payout-success',
      driver_id: '123e4567-e89b-42d3-a456-426614174001',
      phone_e164: '+254712345678',
      amount_minor: 500,
    });
    const result = await service.processB2cResultCallback({
      conversation_id: successful.conversation_id,
      result_code: 0,
      transaction_id: 'B2C-RECEIPT-1',
    });
    expect(result).toMatchObject({
      status: 'succeeded',
      transaction_id: 'B2C-RECEIPT-1',
    });

    const timedOut = await service.requestDriverPayout({
      idempotency_key: 'payout-timeout',
      driver_id: '123e4567-e89b-42d3-a456-426614174001',
      phone_e164: '+254712345678',
      amount_minor: 600,
    });
    const timeoutResult = await service.processB2cTimeoutCallback({
      originator_conversation_id: timedOut.originator_conversation_id,
    });
    expect(timeoutResult?.status).toBe('timed_out');
    expect(releaseDriverPayoutHold).toHaveBeenCalledTimes(1);
    expect(releaseDriverPayoutHold).toHaveBeenCalledWith(
      expect.objectContaining({ payout_id: timedOut.payout_id }),
      'provider_timeout',
    );
  });

  it('refunds succeeded payment intents once and accrues/settles cash commission debt', async () => {
    const onPaymentRefund = jest.fn().mockResolvedValue(undefined);
    const service = createService({ onPaymentRefund });
    const intent = await service.createStkPaymentIntent(stkInput('refund-intent'));
    await service.processStkCallback({
      checkout_request_id: intent.checkout_request_id!,
      result_code: 0,
      raw_payload: { ResultCode: 0 },
    });
    const refunded = await service.refundPaymentIntent(intent.intent_id);
    const replay = await service.refundPaymentIntent(intent.intent_id);
    expect(refunded.status).toBe('refunded');
    expect(replay.status).toBe('refunded');
    expect(onPaymentRefund).toHaveBeenCalledTimes(1);

    const debtInput = {
      driver_id: '123e4567-e89b-42d3-a456-426614174001',
      order_id: '123e4567-e89b-42d3-a456-426614174003',
      gross_fare_minor: 1000,
      commission_minor: 100,
    };
    const debt = await service.recordCashTripCommissionDebt(debtInput);
    const duplicateDebt = await service.recordCashTripCommissionDebt(debtInput);
    expect(duplicateDebt.debt_id).toBe(debt.debt_id);
    expect(
      await service.settleCashCommissionDebt({
        debt_id: debt.debt_id,
        amount_minor: 40,
        actor_id: debt.driver_id,
        actor_role: 'driver',
      }),
    ).toMatchObject({ status: 'partially_settled', settled_minor: 40 });
    expect(
      await service.settleCashCommissionDebt({
        debt_id: debt.debt_id,
        amount_minor: 60,
        actor_id: debt.driver_id,
        actor_role: 'driver',
      }),
    ).toMatchObject({ status: 'settled', settled_minor: 100 });
  });
});
