export type KonaRole = 'guest' | 'client' | 'driver' | 'admin' | 'operator';
export type PassengerGuestRole = 'passenger';
export type SessionRole = KonaRole | PassengerGuestRole;

export interface AuthIdentity {
  userId: string;
  role: KonaRole;
  deviceId: string;
  familyId: string;
  jti: string;
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  refreshExpiresAt: number;
  identity: AuthIdentity;
}

export interface GuestSession {
  guest_session_id: string;
  device_id: string;
  phone_e164: string | null;
  preferred_locale: string;
  active_order_id: string | null;
  converted_client_id: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface AccountProfile {
  subject_id: string;
  subject_role: 'client' | 'driver' | 'admin' | 'operator';
  preferred_locale: string;
  dialect_tag: string | null;
  verification_status: 'unverified' | 'pending' | 'verified' | 'suspended';
  metadata_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export type LanguageCategory = 'regional_indigenous' | 'national_official';

export interface LanguageCountry {
  iso2: string;
  name: string;
  flag: string;
}

export interface LanguageMetadata {
  code: string;
  english_name: string;
  native_name: string;
  aliases: string[];
  category: LanguageCategory;
  countries: LanguageCountry[];
  has_custom_ui_bundle: boolean;
}

export interface LocaleMetadata {
  code: string;
  endonym: string;
  englishName: string;
  aliases: string[];
  category: LanguageCategory;
  countries: LanguageCountry[];
  flags: string[];
  rtl: boolean;
  hasCustomUiBundle: boolean;
}

export interface UiBundle {
  status: 'ok';
  locale: string;
  version: string;
  strings: Record<string, string>;
}

export interface SpeechTranscriptionResponse {
  status: 'ok';
  transcript: string;
  language: string;
  confidence: number | null;
  provider: string;
  cached: boolean;
  fallback_used: boolean;
}

export interface TranslationResult {
  id?: string;
  source_text: string;
  translated_text: string;
  source_locale: string;
  target_locale: string;
  provider: string;
  cached: boolean;
  fallback_used: boolean;
}

export interface PickupEtaResponse {
  status: 'ok' | 'stale' | 'unavailable';
  pickup_eta: {
    vehicle_tier:
      | 'Boda-Boda'
      | 'Small Car-Taxi'
      | 'Minibus/Bus'
      | 'Cargo-Lorry'
      | null;
    terrain_type: 'Paved' | 'Gravel' | 'Mud Track' | null;
    terrain_factor: number | null;
    pickup_distance_meters: number | null;
    pickup_eta_seconds: number | null;
    is_stale: boolean;
    ble_homing_active: boolean;
  };
  sms_summary: string;
  base45_summary: string;
  ussd_summary: string;
  message?: string;
}

export type PaymentRail =
  | 'mpesa_stk'
  | 'mpesa_c2b'
  | 'enterprise_token'
  | 'prepaid_mileage'
  | 'cash';

export type PaymentIntentStatus =
  | 'initiated'
  | 'pending_provider'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded';

export interface PaymentIntent {
  intent_id: string;
  idempotency_key: string;
  purpose: 'trip_fare' | 'mileage_topup' | 'wallet_topup' | 'enterprise_topup';
  payment_method: Extract<PaymentRail, 'mpesa_stk' | 'mpesa_c2b'>;
  payer_id: string;
  payer_role: KonaRole;
  payer_phone_e164: string | null;
  order_id: string | null;
  amount_minor: number;
  currency: string;
  provider: string;
  checkout_request_id: string | null;
  merchant_request_id: string | null;
  provider_receipt_number: string | null;
  account_reference: string;
  status: PaymentIntentStatus;
  result_code: string | null;
  result_desc: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export type DriverPayoutStatus =
  | 'initiated'
  | 'pending_provider'
  | 'succeeded'
  | 'failed'
  | 'timed_out'
  | 'reversed';

export interface DriverPayoutRequest {
  payout_id: string;
  idempotency_key: string;
  driver_id: string;
  phone_e164: string;
  amount_minor: number;
  currency: string;
  command_id: 'BusinessPayment' | 'SalaryPayment' | 'PromotionPayment';
  originator_conversation_id: string | null;
  conversation_id: string | null;
  transaction_id: string | null;
  status: DriverPayoutStatus;
  result_code: string | null;
  result_desc: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export type CashCommissionDebtStatus =
  | 'open'
  | 'partially_settled'
  | 'settled'
  | 'waived';

export interface CashCommissionDebt {
  debt_id: string;
  driver_id: string;
  order_id: string;
  gross_fare_minor: number;
  commission_minor: number;
  settled_minor: number;
  status: CashCommissionDebtStatus;
  created_at: string;
  updated_at: string;
}

export type PaymentCheckoutRail = 'mpesa_stk' | 'cash';

// [AUDIT_DEPENDENCY] Airtel, MTN, Flutterwave, Paystack, and Card have no
// verified KONA payment route or provider enum in Slice H2.
export type UnverifiedPaymentRail =
  | 'airtel_money'
  | 'mtn_momo'
  | 'flutterwave'
  | 'paystack'
  | 'card';

export type PaymentCheckoutLifecycle =
  | 'idle'
  | 'validating'
  | 'submitting'
  | 'awaiting_provider_confirmation'
  | 'timed_out_reconciling'
  | 'queued_offline'
  | 'settled'
  | 'payment_secured'
  | 'failed';

export interface PaymentCheckoutRequest {
  rail: PaymentCheckoutRail;
  purpose: PaymentIntent['purpose'];
  payerId: string;
  payerRole: KonaRole;
  payerPhoneE164?: string;
  amountMinor: number;
  currency?: string;
  orderId?: string;
  idempotencyKey?: string;
}

export type PassengerFleetTier =
  | 'BODA_BODA'
  | 'SMALL_CAR_TAXI'
  | 'MINIBUS_BUS'
  | 'CARGO_LORRY';
export type PassengerTerrain = 'PAVED' | 'GRAVEL' | 'MUD_TRACK';
export type PassengerOrderMode = 'NORMAL' | 'EMERGENCY';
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

export interface PassengerRoutePoint {
  label: string;
  latitude: number;
  longitude: number;
}

export interface PassengerBookingRequest {
  pickup: PassengerRoutePoint;
  destination: PassengerRoutePoint;
  vehicle_tier: PassengerFleetTier;
  terrain_type: PassengerTerrain;
  order_mode: PassengerOrderMode;
}

export interface PassengerQuote {
  quote_id: string;
  expires_at: string;
  vehicle_tier: PassengerFleetTier;
  terrain_type: PassengerTerrain;
  order_mode: PassengerOrderMode;
  trip_distance_meters: number;
  estimated_trip_eta_seconds: number;
  fare: {
    currency: string;
    base_minor: number;
    terrain_adjustment_minor: number;
    total_minor: number;
  };
  fare_by_tier_minor: Readonly<Record<PassengerFleetTier, number>>;
  terrain_adjustments_minor: Readonly<Record<PassengerTerrain, number>>;
}

export interface PassengerOrder {
  order_id: string;
  status: PassengerOrderStatus;
  active_driver_id: string | null;
  pickup_label: string;
  destination_label: string;
  vehicle_tier: PassengerFleetTier;
  terrain_type: PassengerTerrain;
  order_mode: PassengerOrderMode;
  trip_distance_meters: number;
  estimated_trip_eta_seconds: number;
  fare: PassengerQuote['fare'];
  created_at: string;
}

export interface PassengerOrderRequestEnvelope {
  action_type: 'CREATE_TRIP';
  payload: PassengerBookingRequest;
}

export interface PaymentReceipt {
  intent: PaymentIntent;
  rail: PaymentCheckoutRail;
}

export interface DriverEarningsSummary {
  gross_fare_minor: number;
  platform_commission_minor: number;
  net_payable_minor: number;
  open_cash_commission_debt_minor: number;
  currency: string;
}

export type CommunitySubscriberRole = KonaRole;
export type CommunityActorRole = 'client' | 'driver' | 'admin' | 'operator';
export type SubscriptionTopic =
  | 'service_alerts'
  | 'corridor_updates'
  | 'safety_bulletins'
  | 'product_updates'
  | 'promotions';
export type SubscriptionChannel = 'in_app' | 'sms' | 'ussd' | 'email';
export type FollowTargetType = 'driver' | 'organization' | 'corridor';
export type CommentTargetType =
  | 'corridor'
  | 'announcement'
  | 'driver_profile'
  | 'trip_post';
export type CommentStatus = 'published' | 'flagged' | 'hidden';

export interface CommunityComment {
  comment_id: string;
  target_type: CommentTargetType;
  target_id: string;
  parent_comment_id: string | null;
  author_id: string;
  author_role: CommunityActorRole;
  body: string;
  source_locale: string;
  status: CommentStatus;
  created_at: string;
  updated_at: string;
}

export interface CommunitySubscription {
  subscription_id: string;
  subscriber_id: string;
  subscriber_role: CommunitySubscriberRole;
  topic: SubscriptionTopic;
  channel: SubscriptionChannel;
  destination: string | null;
  locale: string;
  status: 'active' | 'unsubscribed';
  created_at: string;
  updated_at: string;
}

export interface SocialFollow {
  follow_id: string;
  follower_id: string;
  follower_role: CommunityActorRole;
  target_id: string;
  target_type: FollowTargetType;
  status: 'active' | 'unfollowed';
  created_at: string;
  updated_at: string;
}

export type HelplineRole = KonaRole;
export type HelplineChannelType =
  | 'voice_toll_free'
  | 'sms_shortcode'
  | 'ussd'
  | 'whatsapp'
  | 'in_app_sos';
export type HelplineUrgency = 'standard' | 'urgent' | 'sos';
export type HelplineSessionStatus = 'initiated' | 'connected' | 'closed';
export type ComplaintStatus =
  | 'submitted'
  | 'under_review'
  | 'escalated'
  | 'resolved'
  | 'dismissed';
export type ComplaintCategory =
  | 'safety'
  | 'fare_dispute'
  | 'misconduct'
  | 'vehicle_condition'
  | 'accessibility'
  | 'contract_dispute'
  | 'other';
export type ComplaintSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface HelplineChannel {
  helpline_id: string;
  region_code: string;
  label: string;
  channel_type: HelplineChannelType;
  contact_value: string;
  supported_locales: string[];
  priority_order: number;
  is_24_7: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PlatformComplaint {
  complaint_id: string;
  complainant_id: string;
  complainant_role: HelplineRole;
  // [AUDIT_DEPENDENCY] Against-role and evidence DTO details were not fully frozen in Prompt 1.
  against_id: string | null;
  against_role: 'client' | 'driver' | 'organization' | 'platform' | null;
  order_id: string | null;
  category:
    | 'safety'
    | 'fare_dispute'
    | 'misconduct'
    | 'vehicle_condition'
    | 'accessibility'
    | 'contract_dispute'
    | 'other';
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  source_locale: string;
  evidence_refs: unknown[];
  status: ComplaintStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface HelplineSession {
  session_id: string;
  caller_id: string;
  caller_role: HelplineRole;
  helpline_id: string | null;
  order_id: string | null;
  locale: string;
  urgency: HelplineUrgency;
  status: HelplineSessionStatus;
  created_at: string;
  updated_at: string;
}

export type SyncActionType =
  | 'CREATE_TRIP'
  | 'START_RIDE'
  | 'UPDATE_FARE'
  | 'END_RIDE'
  | 'BOOKING_LOCK'
  | 'BOOKING_REVERSAL'
  | 'TRIP_SETTLEMENT'
  | 'ORDER_STATUS_UPDATE'
  | 'DRIVER_LOCATION_UPDATE'
  | 'DISPATCH_OFFER_RESPONSE'
  | 'MILEAGE_DEDUCTION';

export interface SyncAction {
  idempotency_key: string;
  action_type: SyncActionType;
  payload: Record<string, unknown>;
}

export type OutboxState = 'pending' | 'retrying' | 'synced' | 'failed';

export interface OutboxRecord {
  idempotency_key: string;
  order_id: string;
  action_type: string;
  payload: Record<string, unknown>;
  state: OutboxState;
  attempt_count: number;
  created_at: number;
  next_attempt_at: number | null;
  // [AUDIT_DEPENDENCY] The current SQLite CHECK only stores pending/synced/failed.
  device_id?: string;
  device_seq?: number;
  envelope_version?: 'ledger-envelope-v1';
}

export interface DisplayPreferences {
  theme: 'light' | 'dark' | 'system';
  highContrast: boolean;
  lowData: boolean;
  reduceMotion: boolean;
  locale?: string;
  dialectTag?: string;
}
