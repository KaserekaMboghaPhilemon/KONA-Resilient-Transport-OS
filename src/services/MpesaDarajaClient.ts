import { Buffer } from 'node:buffer';

export interface MpesaDarajaConfig {
  environment: 'sandbox' | 'production';
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  callbackBaseUrl: string;
  webhookSecret: string;
  b2cInitiatorName?: string;
  b2cSecurityCredential?: string;
  b2cResultUrl?: string;
  b2cTimeoutUrl?: string;
  b2cQueueTimeoutUrl?: string;
  b2cApiVersion?: 'v1' | 'v3';
}

export interface MpesaHttpResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type MpesaHttpTransport = (
  url: string,
  init?: RequestInit,
) => Promise<MpesaHttpResponse>;

export interface InitiateStkPushInput {
  phone_e164: string;
  amount_minor: number;
  account_reference: string;
  transaction_desc: string;
}

export interface StkPushResult {
  checkout_request_id: string;
  merchant_request_id: string;
  customer_message?: string;
  raw: Record<string, unknown>;
}

export interface InitiateB2cPayoutInput {
  phone_e164: string;
  amount_minor: number;
  command_id: 'BusinessPayment' | 'SalaryPayment' | 'PromotionPayment';
  remarks: string;
  occasion?: string;
}

export interface B2cPayoutResult {
  originator_conversation_id: string;
  conversation_id: string;
  response_description?: string;
  raw: Record<string, unknown>;
}

export interface MpesaDarajaClientOptions {
  config?: MpesaDarajaConfig;
  transport?: MpesaHttpTransport;
  clock?: () => number;
}

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

const CALLBACK_PATHS = {
  stk: '/api/v1/payments/callbacks/stk',
  c2bValidation: '/api/v1/payments/callbacks/c2b/validate',
  c2bConfirmation: '/api/v1/payments/callbacks/c2b/confirm',
} as const;
const BLOCKED_CALLBACK_SUBSTRINGS = ['mpesa', 'm-pesa', 'safaricom'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`[MpesaDarajaClient] Required configuration ${name} is missing.`);
  }
  return value;
}

function configFromEnvironment(): MpesaDarajaConfig {
  const environment = requiredEnv('MPESA_ENV');
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('[MpesaDarajaClient] MPESA_ENV must be sandbox or production.');
  }
  return {
    environment,
    consumerKey: requiredEnv('MPESA_CONSUMER_KEY'),
    consumerSecret: requiredEnv('MPESA_CONSUMER_SECRET'),
    shortcode: requiredEnv('MPESA_SHORTCODE'),
    passkey: requiredEnv('MPESA_PASSKEY'),
    callbackBaseUrl: requiredEnv('MPESA_CALLBACK_BASE_URL'),
    webhookSecret: requiredEnv('MPESA_WEBHOOK_SECRET'),
  };
}

function assertConfig(config: MpesaDarajaConfig): void {
  if (config.environment !== 'sandbox' && config.environment !== 'production') {
    throw new Error('[MpesaDarajaClient] MPESA_ENV must be sandbox or production.');
  }
  for (const [label, value] of Object.entries({
    MPESA_CONSUMER_KEY: config.consumerKey,
    MPESA_CONSUMER_SECRET: config.consumerSecret,
    MPESA_SHORTCODE: config.shortcode,
    MPESA_PASSKEY: config.passkey,
    MPESA_CALLBACK_BASE_URL: config.callbackBaseUrl,
    MPESA_WEBHOOK_SECRET: config.webhookSecret,
  })) {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`[MpesaDarajaClient] Required configuration ${label} is missing.`);
    }
  }
}

function responseMessage(body: Record<string, unknown>): string | undefined {
  const value = body.CustomerMessage ?? body.ResponseDescription ?? body.ResultDesc;
  return typeof value === 'string' ? value : undefined;
}

export class MpesaDarajaClient {
  private readonly config: MpesaDarajaConfig | null;
  private readonly transport: MpesaHttpTransport;
  private readonly clock: () => number;
  private tokenCache: TokenCacheEntry | null = null;
  private tokenRequest: Promise<string> | null = null;

  constructor(options: MpesaDarajaClientOptions = {}) {
    this.config = options.config ?? null;
    this.transport = options.transport ?? ((url, init) => fetch(url, init));
    this.clock = options.clock ?? Date.now;
  }

  async initiateStkPush(input: InitiateStkPushInput): Promise<StkPushResult> {
    const config = this.getConfig();
    const phone = input.phone_e164;
    if (!/^\+[1-9]\d{1,14}$/.test(phone)) {
      throw new TypeError('phone_e164 must be a valid E.164 number.');
    }
    if (!Number.isSafeInteger(input.amount_minor) || input.amount_minor <= 0) {
      throw new TypeError('amount_minor must be a positive whole KES amount.');
    }

    const timestamp = this.timestamp();
    const password = Buffer.from(
      `${config.shortcode}${config.passkey}${timestamp}`,
    ).toString('base64');
    const result = await this.requestJson(
      '/mpesa/stkpush/v1/processrequest',
      {
        BusinessShortCode: config.shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: 'CustomerPayBillOnline',
        Amount: input.amount_minor,
        PartyA: phone.slice(1),
        PartyB: config.shortcode,
        PhoneNumber: phone.slice(1),
        CallBackURL: this.callbackUrl(CALLBACK_PATHS.stk),
        AccountReference: input.account_reference,
        TransactionDesc: input.transaction_desc,
      },
    );
    const checkoutRequestId = result.CheckoutRequestID;
    const merchantRequestId = result.MerchantRequestID;
    if (
      typeof checkoutRequestId !== 'string' ||
      checkoutRequestId.length === 0 ||
      typeof merchantRequestId !== 'string' ||
      merchantRequestId.length === 0
    ) {
      throw new Error('[MpesaDarajaClient] STK Push response is missing request identifiers.');
    }
    return {
      checkout_request_id: checkoutRequestId,
      merchant_request_id: merchantRequestId,
      ...(typeof result.CustomerMessage === 'string'
        ? { customer_message: result.CustomerMessage }
        : {}),
      raw: result,
    };
  }

  async queryStkPushStatus(checkoutRequestId: string): Promise<Record<string, unknown>> {
    const config = this.getConfig();
    const timestamp = this.timestamp();
    const password = Buffer.from(
      `${config.shortcode}${config.passkey}${timestamp}`,
    ).toString('base64');
    return this.requestJson('/mpesa/stkpushquery/v1/query', {
      BusinessShortCode: config.shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    });
  }

  async registerC2bUrls(): Promise<Record<string, unknown>> {
    const config = this.getConfig();
    return this.requestJson('/mpesa/c2b/v1/registerurl', {
      ShortCode: config.shortcode,
      ResponseType: 'Completed',
      ConfirmationURL: this.callbackUrl(CALLBACK_PATHS.c2bConfirmation),
      ValidationURL: this.callbackUrl(CALLBACK_PATHS.c2bValidation),
    });
  }

  async initiateB2cPayout(input: InitiateB2cPayoutInput): Promise<B2cPayoutResult> {
    const config = this.getConfig();
    const b2c = this.getB2cConfig(config);
    if (!/^\+[1-9]\d{1,14}$/.test(input.phone_e164)) {
      throw new TypeError('phone_e164 must be a valid E.164 number.');
    }
    if (!Number.isSafeInteger(input.amount_minor) || input.amount_minor <= 0) {
      throw new TypeError('amount_minor must be a positive whole KES amount.');
    }
    if (
      !['BusinessPayment', 'SalaryPayment', 'PromotionPayment'].includes(input.command_id)
    ) {
      throw new TypeError('command_id is not a supported Daraja B2C command.');
    }
    const result = await this.requestJson(
      `/mpesa/b2c/${b2c.apiVersion}/paymentrequest`,
      {
        InitiatorName: b2c.initiatorName,
        SecurityCredential: b2c.securityCredential,
        CommandID: input.command_id,
        Amount: input.amount_minor,
        PartyA: config.shortcode,
        PartyB: input.phone_e164.slice(1),
        Remarks: input.remarks,
        QueueTimeOutURL: b2c.queueTimeoutUrl,
        TimeoutURL: b2c.timeoutUrl,
        ResultURL: b2c.resultUrl,
        Occasion: input.occasion ?? '',
      },
    );
    const originatorId = result.OriginatorConversationID;
    const conversationId = result.ConversationID;
    if (
      typeof originatorId !== 'string' ||
      !originatorId ||
      typeof conversationId !== 'string' ||
      !conversationId
    ) {
      throw new Error('[MpesaDarajaClient] B2C response is missing conversation identifiers.');
    }
    return {
      originator_conversation_id: originatorId,
      conversation_id: conversationId,
      ...(typeof result.ResponseDescription === 'string'
        ? { response_description: result.ResponseDescription }
        : {}),
      raw: result,
    };
  }

  callbackUrl(path: string): string {
    const config = this.getConfig();
    let url: URL;
    try {
      url = new URL(path, `${config.callbackBaseUrl.replace(/\/+$/, '')}/`);
    } catch {
      throw new Error('[MpesaDarajaClient] MPESA_CALLBACK_BASE_URL is invalid.');
    }
    const normalized = url.toString().toLowerCase();
    if (BLOCKED_CALLBACK_SUBSTRINGS.some((substring) => normalized.includes(substring))) {
      throw new Error('[MpesaDarajaClient] Callback URL contains a blocked provider substring.');
    }
    if (
      (config.environment === 'production' && url.protocol !== 'https:') ||
      (url.protocol !== 'https:' && url.protocol !== 'http:')
    ) {
      throw new Error('[MpesaDarajaClient] Callback URL must use HTTPS in production.');
    }
    url.searchParams.set('token', config.webhookSecret);
    return url.toString();
  }

  private getConfig(): MpesaDarajaConfig {
    const config = this.config ?? configFromEnvironment();
    assertConfig(config);
    return config;
  }

  private getB2cConfig(config: MpesaDarajaConfig): {
    initiatorName: string;
    securityCredential: string;
    resultUrl: string;
    timeoutUrl: string;
    queueTimeoutUrl: string;
    apiVersion: 'v1' | 'v3';
  } {
    const requiredB2cValue = (configured: string | undefined, envName: string): string => {
      const value = configured?.trim() || process.env[envName]?.trim();
      if (!value) {
        throw new Error(`[MpesaDarajaClient] Required configuration ${envName} is missing.`);
      }
      return value;
    };
    const apiVersion =
      config.b2cApiVersion ?? process.env.MPESA_B2C_API_VERSION?.trim() ?? 'v3';
    if (apiVersion !== 'v1' && apiVersion !== 'v3') {
      throw new Error('[MpesaDarajaClient] MPESA_B2C_API_VERSION must be v1 or v3.');
    }
    const resultUrl = this.safeProviderCallbackUrl(
      requiredB2cValue(config.b2cResultUrl, 'MPESA_B2C_RESULT_URL'),
      'MPESA_B2C_RESULT_URL',
    );
    const timeoutUrl = this.safeProviderCallbackUrl(
      requiredB2cValue(config.b2cTimeoutUrl, 'MPESA_B2C_TIMEOUT_URL'),
      'MPESA_B2C_TIMEOUT_URL',
    );
    const queueTimeoutUrl = this.safeProviderCallbackUrl(
      requiredB2cValue(config.b2cQueueTimeoutUrl, 'MPESA_B2C_QUEUE_TIMEOUT_URL'),
      'MPESA_B2C_QUEUE_TIMEOUT_URL',
    );
    return {
      initiatorName: requiredB2cValue(
        config.b2cInitiatorName,
        'MPESA_B2C_INITIATOR_NAME',
      ),
      securityCredential: requiredB2cValue(
        config.b2cSecurityCredential,
        'MPESA_B2C_SECURITY_CREDENTIAL',
      ),
      resultUrl,
      timeoutUrl,
      queueTimeoutUrl,
      apiVersion,
    };
  }

  private safeProviderCallbackUrl(value: string, label: string): string {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`[MpesaDarajaClient] ${label} is invalid.`);
    }
    const normalized = url.toString().toLowerCase();
    if (BLOCKED_CALLBACK_SUBSTRINGS.some((substring) => normalized.includes(substring))) {
      throw new Error(`[MpesaDarajaClient] ${label} contains a blocked provider substring.`);
    }
    const config = this.getConfig();
    if (
      (config.environment === 'production' && url.protocol !== 'https:') ||
      (url.protocol !== 'https:' && url.protocol !== 'http:')
    ) {
      throw new Error(`[MpesaDarajaClient] ${label} must use HTTPS in production.`);
    }
    url.searchParams.set('token', config.webhookSecret);
    return url.toString();
  }

  private baseUrl(): string {
    return this.getConfig().environment === 'production'
      ? 'https://api.safaricom.co.ke'
      : 'https://sandbox.safaricom.co.ke';
  }

  private async getAccessToken(): Promise<string> {
    if (this.tokenCache && this.clock() < this.tokenCache.expiresAt) {
      return this.tokenCache.token;
    }
    if (this.tokenRequest) {
      return this.tokenRequest;
    }

    this.tokenRequest = this.fetchAccessToken();
    try {
      return await this.tokenRequest;
    } finally {
      this.tokenRequest = null;
    }
  }

  private async fetchAccessToken(): Promise<string> {
    const config = this.getConfig();
    let response: MpesaHttpResponse;
    try {
      response = await this.transport(
        `${this.baseUrl()}/oauth/v1/generate?grant_type=client_credentials`,
        {
          method: 'GET',
          headers: {
            Authorization: `Basic ${Buffer.from(
              `${config.consumerKey}:${config.consumerSecret}`,
            ).toString('base64')}`,
          },
        },
      );
    } catch {
      throw new Error('[MpesaDarajaClient] OAuth token request failed.');
    }
    if (!response.ok) {
      throw new Error('[MpesaDarajaClient] OAuth token request was rejected.');
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error('[MpesaDarajaClient] OAuth token response was invalid.');
    }
    if (!isRecord(body) || typeof body.access_token !== 'string') {
      throw new Error('[MpesaDarajaClient] OAuth token response was invalid.');
    }
    const expiresIn = Number(body.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error('[MpesaDarajaClient] OAuth token expiry was invalid.');
    }
    this.tokenCache = {
      token: body.access_token,
      expiresAt: this.clock() + Math.max(0, expiresIn - 60) * 1000,
    };
    return body.access_token;
  }

  private async requestJson(
    path: string,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const token = await this.getAccessToken();
    let response: MpesaHttpResponse;
    try {
      response = await this.transport(`${this.baseUrl()}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new Error('[MpesaDarajaClient] Daraja request failed.');
    }
    if (!response.ok) {
      throw new Error('[MpesaDarajaClient] Daraja request was rejected.');
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error('[MpesaDarajaClient] Daraja response was invalid.');
    }
    if (!isRecord(body)) {
      throw new Error('[MpesaDarajaClient] Daraja response was invalid.');
    }
    const responseCode = body.ResponseCode;
    if (responseCode !== undefined && String(responseCode) !== '0') {
      throw new Error(
        `[MpesaDarajaClient] ${responseMessage(body) ?? 'Daraja request was rejected.'}`,
      );
    }
    return body;
  }

  private timestamp(): string {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(this.clock()));
    const values = Object.fromEntries(
      parts.map((part) => [part.type, part.value]),
    );
    return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
  }
}
