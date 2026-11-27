CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE order_status AS ENUM (
    'pending_payment',
    'escrow_locked',
    'awaiting_driver',
    'assigned',
    'en_route_pickup',
    'in_trip',
    'completed',
    'settled',
    'cancelled',
    'expired',
    'reversed'
);

CREATE TYPE escrow_status AS ENUM (
    'locked',
    'settled',
    'reversed',
    'expired'
);

CREATE TYPE ledger_account_type AS ENUM (
    'client_payment_node',
    'driver_storage_wallet',
    'driver_cashout',
    'platform_treasury',
    'mileage_token_liability'
);

CREATE TYPE ledger_transaction_type AS ENUM (
    'booking_lock',
    'trip_settlement',
    'booking_reversal',
    'manual_adjustment',
    'mileage_purchase',
    'mileage_settlement',
    'referral_reward'
);

CREATE TYPE ledger_transaction_status AS ENUM (
    'draft',
    'posted',
    'reversed'
);

CREATE TYPE ledger_entry_side AS ENUM (
    'debit',
    'credit'
);

CREATE TYPE driver_availability_status AS ENUM (
    'offline',
    'available',
    'locked',
    'predictive_eligible'
);

CREATE TYPE allocation_mode AS ENUM (
    'predictive_window',
    'fallback_hexagon'
);

CREATE TYPE dispatch_status AS ENUM (
    'offered',
    'bid_submitted',
    'accepted',
    'rejected',
    'expired',
    'cancelled'
);

CREATE TABLE clients (
    client_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name TEXT NOT NULL,
    phone_e164 TEXT NOT NULL UNIQUE,
    default_currency_code CHAR(3) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (default_currency_code = UPPER(default_currency_code))
);

CREATE TABLE drivers (
    driver_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name TEXT NOT NULL,
    phone_e164 TEXT NOT NULL UNIQUE,
    home_h3_cell VARCHAR(16) NOT NULL,
    vehicle_tier VARCHAR(32) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ledger_accounts (
    ledger_account_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_type ledger_account_type NOT NULL,
    currency_code CHAR(3) NOT NULL,
    client_id UUID NULL REFERENCES clients(client_id),
    driver_id UUID NULL REFERENCES drivers(driver_id),
    account_name TEXT NOT NULL,
    current_balance_minor BIGINT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (currency_code = UPPER(currency_code)),
    CHECK (
        (
            account_type = 'client_payment_node'
            AND client_id IS NOT NULL
            AND driver_id IS NULL
        ) OR (
            account_type IN ('driver_storage_wallet', 'driver_cashout')
            AND client_id IS NULL
            AND driver_id IS NOT NULL
        ) OR (
            account_type = 'platform_treasury'
            AND client_id IS NULL
            AND driver_id IS NULL
        ) OR (
            account_type = 'mileage_token_liability'
            AND client_id IS NOT NULL
            AND driver_id IS NULL
        )
    )
);

CREATE UNIQUE INDEX uq_ledger_client_payment_node
    ON ledger_accounts (client_id, currency_code, account_type)
    WHERE account_type = 'client_payment_node';

CREATE UNIQUE INDEX uq_ledger_driver_storage_wallet
    ON ledger_accounts (driver_id, currency_code, account_type)
    WHERE account_type = 'driver_storage_wallet';

CREATE UNIQUE INDEX uq_ledger_driver_cashout
    ON ledger_accounts (driver_id, currency_code, account_type)
    WHERE account_type = 'driver_cashout';

CREATE UNIQUE INDEX uq_ledger_platform_treasury
    ON ledger_accounts (currency_code, account_type)
    WHERE account_type = 'platform_treasury';

CREATE UNIQUE INDEX uq_ledger_mileage_token_liability
    ON ledger_accounts (client_id, currency_code)
    WHERE account_type = 'mileage_token_liability';

CREATE TABLE ride_orders (
    order_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES clients(client_id),
    active_driver_id UUID NULL REFERENCES drivers(driver_id),
    status order_status NOT NULL DEFAULT 'pending_payment',
    requested_h3_cell VARCHAR(16) NOT NULL,
    destination_h3_cell VARCHAR(16) NOT NULL,
    requested_vehicle_tier VARCHAR(32) NULL,
    pickup_latitude NUMERIC(10,7) NULL,
    pickup_longitude NUMERIC(10,7) NULL,
    pickup_location_updated_at TIMESTAMPTZ NULL,
    pickup_anchor_h3_cell VARCHAR(16) NULL,
    pickup_anchor_h3_res SMALLINT NULL CONSTRAINT chk_ride_orders_pickup_anchor_h3_res CHECK (pickup_anchor_h3_res IS NULL OR pickup_anchor_h3_res IN (12, 13)),
    pickup_accuracy_meters NUMERIC(8,2) NULL CONSTRAINT chk_ride_orders_pickup_accuracy_nonnegative CHECK (pickup_accuracy_meters IS NULL OR pickup_accuracy_meters >= 0),
    pickup_landmark VARCHAR(96) NULL,
    voice_cue_code VARCHAR(24) NULL,
    voice_cue_text VARCHAR(96) NULL,
    destination_latitude NUMERIC(10,7) NULL,
    destination_longitude NUMERIC(10,7) NULL,
    destination_location_updated_at TIMESTAMPTZ NULL,
    terrain_type VARCHAR(16) NULL,
    terrain_factor NUMERIC(5,3) NULL,
    confirmed_vehicle_tier VARCHAR(32) NULL,
    pickup_confirmed_at TIMESTAMPTZ NULL,
    pickup_distance_meters NUMERIC(12,2) NULL,
    pickup_eta_seconds INTEGER NULL,
    pickup_eta_calculated_at TIMESTAMPTZ NULL,
    ble_homing_active BOOLEAN NULL,
    quoted_fare_minor BIGINT NOT NULL,
    currency_code CHAR(3) NOT NULL,
    driver_share_bps SMALLINT NOT NULL,
    kona_commission_bps SMALLINT NOT NULL,
    booking_confirmed_at TIMESTAMPTZ NULL,
    assigned_at TIMESTAMPTZ NULL,
    pickup_started_at TIMESTAMPTZ NULL,
    trip_started_at TIMESTAMPTZ NULL,
    completed_at TIMESTAMPTZ NULL,
    settled_at TIMESTAMPTZ NULL,
    cancelled_at TIMESTAMPTZ NULL,
    expired_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (quoted_fare_minor > 0),
    CHECK (currency_code = UPPER(currency_code)),
    CHECK (driver_share_bps > 0 AND driver_share_bps < 10000),
    CHECK (kona_commission_bps > 0 AND kona_commission_bps < 10000),
    CHECK (driver_share_bps + kona_commission_bps = 10000)
);

CREATE UNIQUE INDEX uq_driver_single_open_order
    ON ride_orders (active_driver_id)
    WHERE active_driver_id IS NOT NULL
      AND status IN ('assigned', 'en_route_pickup', 'in_trip', 'completed');

CREATE TABLE booking_escrows (
    escrow_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL UNIQUE REFERENCES ride_orders(order_id),
    source_client_payment_account_id UUID NOT NULL REFERENCES ledger_accounts(ledger_account_id),
    target_driver_storage_wallet_account_id UUID NOT NULL REFERENCES ledger_accounts(ledger_account_id),
    locked_amount_minor BIGINT NOT NULL,
    currency_code CHAR(3) NOT NULL,
    status escrow_status NOT NULL DEFAULT 'locked',
    locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    settled_at TIMESTAMPTZ NULL,
    reversed_at TIMESTAMPTZ NULL,
    timeout_at TIMESTAMPTZ NOT NULL,
    reversal_reason TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (locked_amount_minor > 0),
    CHECK (currency_code = UPPER(currency_code))
);

CREATE TABLE ledger_transactions (
    ledger_transaction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NULL REFERENCES ride_orders(order_id),
    escrow_id UUID NULL REFERENCES booking_escrows(escrow_id),
    transaction_type ledger_transaction_type NOT NULL,
    status ledger_transaction_status NOT NULL DEFAULT 'draft',
    currency_code CHAR(3) NOT NULL,
    external_reference TEXT NULL UNIQUE,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    posted_at TIMESTAMPTZ NULL,
    reversed_at TIMESTAMPTZ NULL,
    CHECK (currency_code = UPPER(currency_code))
);

CREATE TABLE ledger_entries (
    ledger_entry_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ledger_transaction_id UUID NOT NULL REFERENCES ledger_transactions(ledger_transaction_id) ON DELETE CASCADE,
    ledger_account_id UUID NOT NULL REFERENCES ledger_accounts(ledger_account_id),
    entry_side ledger_entry_side NOT NULL,
    amount_minor BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (amount_minor > 0)
);

CREATE INDEX ix_ledger_entries_transaction
    ON ledger_entries (ledger_transaction_id);

CREATE INDEX ix_ledger_entries_account
    ON ledger_entries (ledger_account_id, created_at DESC);

CREATE TABLE mileage_wallets (
    client_id UUID NOT NULL REFERENCES clients(client_id) ON DELETE CASCADE,
    currency_code CHAR(3) NOT NULL,
    balance_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    reserved_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (client_id, currency_code),
    CHECK (balance_km >= 0),
    CHECK (reserved_km >= 0),
    CHECK (currency_code = UPPER(currency_code))
);

CREATE TABLE mileage_rate_snapshots (
    rate_snapshot_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    currency_code CHAR(3) NOT NULL,
    rate_per_km_minor NUMERIC(20,6) NOT NULL,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    rate_source VARCHAR(64) NOT NULL,
    CHECK (rate_per_km_minor > 0),
    CHECK (currency_code = UPPER(currency_code))
);

CREATE TABLE mileage_purchases (
    purchase_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id UUID NOT NULL REFERENCES clients(client_id),
    currency_code CHAR(3) NOT NULL,
    rate_snapshot_id UUID NOT NULL REFERENCES mileage_rate_snapshots(rate_snapshot_id),
    purchased_km NUMERIC(14,3) NOT NULL,
    available_km NUMERIC(14,3) NOT NULL,
    reserved_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    spent_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    cost_recognized_minor NUMERIC(20,0) NOT NULL DEFAULT 0,
    amount_minor BIGINT NOT NULL,
    payment_account_id UUID NOT NULL REFERENCES ledger_accounts(ledger_account_id),
    ledger_transaction_id UUID NOT NULL UNIQUE REFERENCES ledger_transactions(ledger_transaction_id),
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    purchased_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (purchased_km > 0),
    CHECK (available_km >= 0),
    CHECK (reserved_km >= 0),
    CHECK (spent_km >= 0),
    CHECK (available_km + reserved_km + spent_km = purchased_km),
    CHECK (amount_minor > 0),
    CHECK (cost_recognized_minor >= 0 AND cost_recognized_minor <= amount_minor),
    CHECK (currency_code = UPPER(currency_code))
);

CREATE INDEX ix_mileage_purchases_available_fifo
    ON mileage_purchases (client_id, currency_code, purchased_at, purchase_id)
    WHERE available_km > 0;

CREATE TABLE mileage_reservations (
    reservation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL UNIQUE REFERENCES ride_orders(order_id),
    client_id UUID NOT NULL REFERENCES clients(client_id),
    currency_code CHAR(3) NOT NULL,
    reserved_km NUMERIC(14,3) NOT NULL,
    consumed_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    released_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    actual_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    shortfall_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    payout_amount_minor BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'reserved',
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NULL,
    CHECK (reserved_km > 0),
    CHECK (consumed_km >= 0 AND consumed_km <= reserved_km),
    CHECK (released_km >= 0 AND consumed_km + released_km <= reserved_km),
    CHECK (actual_km >= 0 AND shortfall_km >= 0),
    CHECK (payout_amount_minor >= 0),
    CHECK (status IN ('reserved', 'in_progress', 'settled', 'cancelled', 'shortfall_pending'))
);

CREATE TABLE mileage_reservation_lots (
    reservation_id UUID NOT NULL REFERENCES mileage_reservations(reservation_id) ON DELETE CASCADE,
    purchase_id UUID NOT NULL REFERENCES mileage_purchases(purchase_id),
    reserved_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    additional_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    consumed_reserved_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    consumed_additional_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    released_km NUMERIC(14,3) NOT NULL DEFAULT 0,
    cost_recognized_minor BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (reservation_id, purchase_id),
    CHECK (reserved_km >= 0 AND additional_km >= 0),
    CHECK (consumed_reserved_km >= 0 AND consumed_reserved_km + released_km <= reserved_km),
    CHECK (consumed_additional_km >= 0 AND consumed_additional_km <= additional_km),
    CHECK (released_km >= 0 AND cost_recognized_minor >= 0)
);

CREATE TABLE mileage_deductions (
    deduction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reservation_id UUID NOT NULL REFERENCES mileage_reservations(reservation_id),
    order_id UUID NOT NULL REFERENCES ride_orders(order_id),
    actual_km NUMERIC(14,3) NOT NULL,
    incremental_km NUMERIC(14,3) NOT NULL,
    deducted_km NUMERIC(14,3) NOT NULL,
    shortfall_km NUMERIC(14,3) NOT NULL,
    shortfall_detected BOOLEAN NOT NULL,
    phase VARCHAR(16) NOT NULL,
    settlement_status VARCHAR(24) NOT NULL,
    payout_amount_minor BIGINT NOT NULL DEFAULT 0,
    driver_share_bps SMALLINT NULL,
    kona_commission_bps SMALLINT NULL,
    ledger_transaction_id UUID NULL REFERENCES ledger_transactions(ledger_transaction_id),
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (actual_km >= 0 AND incremental_km >= 0),
    CHECK (deducted_km >= 0 AND shortfall_km >= 0),
    CHECK (payout_amount_minor >= 0),
    CHECK (phase IN ('progress', 'complete')),
    CHECK (settlement_status IN ('deducted', 'settled', 'shortfall_pending'))
);

CREATE INDEX ix_mileage_deductions_order_created
    ON mileage_deductions (order_id, created_at, deduction_id);

CREATE TABLE mileage_deduction_lots (
    deduction_id UUID NOT NULL REFERENCES mileage_deductions(deduction_id) ON DELETE CASCADE,
    purchase_id UUID NOT NULL REFERENCES mileage_purchases(purchase_id),
    deducted_km NUMERIC(14,3) NOT NULL,
    value_minor BIGINT NOT NULL,
    PRIMARY KEY (deduction_id, purchase_id),
    CHECK (deducted_km > 0 AND value_minor >= 0)
);

CREATE TABLE mileage_idempotency_keys (
    idempotency_key VARCHAR(128) PRIMARY KEY,
    operation_type VARCHAR(32) NOT NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    result_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE driver_states (
    driver_id UUID PRIMARY KEY REFERENCES drivers(driver_id),
    active_order_id UUID NULL UNIQUE REFERENCES ride_orders(order_id),
    availability_status driver_availability_status NOT NULL DEFAULT 'offline',
    active_order_status order_status NULL,
    current_h3_cell VARCHAR(16) NOT NULL,
    Time_To_Complete NUMERIC(8,2) NULL,
    Km_Remained NUMERIC(8,3) NULL,
    predictive_time_threshold_minutes NUMERIC(8,2) NOT NULL DEFAULT 8.00,
    predictive_km_threshold NUMERIC(8,3) NOT NULL DEFAULT 3.000,
    predictive_window_open BOOLEAN NOT NULL DEFAULT FALSE,
    driver_split_ledger_balance_minor BIGINT NOT NULL DEFAULT 0,
    kona_corporate_split_ledger_balance_minor BIGINT NOT NULL DEFAULT 0,
    lockout_reason TEXT NULL,
    last_tracker_update_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (Time_To_Complete IS NULL OR Time_To_Complete >= 0),
    CHECK (Km_Remained IS NULL OR Km_Remained >= 0),
    CHECK (
        (active_order_id IS NULL AND active_order_status IS NULL)
        OR (active_order_id IS NOT NULL AND active_order_status IS NOT NULL)
    )
);

CREATE INDEX ix_driver_states_allocation_window
    ON driver_states (availability_status, predictive_window_open, current_h3_cell);

CREATE TABLE dispatch_offers (
    dispatch_offer_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES ride_orders(order_id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES drivers(driver_id),
    allocation_mode allocation_mode NOT NULL,
    source_h3_cell VARCHAR(16) NOT NULL,
    proximity_ring SMALLINT NOT NULL DEFAULT 0,
    offered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    status dispatch_status NOT NULL DEFAULT 'offered',
    bid_amount_minor BIGINT NULL,
    bid_submitted_at TIMESTAMPTZ NULL,
    accepted_at TIMESTAMPTZ NULL,
    rejected_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (proximity_ring >= 0),
    CHECK (bid_amount_minor IS NULL OR bid_amount_minor > 0),
    UNIQUE (order_id, driver_id)
);

CREATE INDEX ix_dispatch_offers_matching
    ON dispatch_offers (order_id, allocation_mode, status, expires_at);

-- Runtime repository tables used by the Express sync controller.
CREATE TABLE trips (
    order_id UUID PRIMARY KEY,
    driver_id UUID NOT NULL REFERENCES drivers(driver_id),
    origin TEXT NULL,
    destination TEXT NULL,
    status TEXT NOT NULL,
    fare_amount NUMERIC(20, 2) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ix_trips_status_order
    ON trips (status, order_id);

CREATE TABLE trip_telemetry_points (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    trip_id UUID NOT NULL REFERENCES trips(order_id) ON DELETE CASCADE,
    latitude NUMERIC(10,7) NOT NULL,
    longitude NUMERIC(10,7) NOT NULL,
    speed NUMERIC(10,2) NULL,
    accuracy_meters NUMERIC(8,2) NULL CONSTRAINT chk_trip_telemetry_accuracy_nonnegative CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0),
    timestamp BIGINT NOT NULL,
    CHECK (latitude BETWEEN -90 AND 90),
    CHECK (longitude BETWEEN -180 AND 180),
    CHECK (speed IS NULL OR speed >= 0)
);

CREATE INDEX ix_trip_telemetry_trip_timestamp
    ON trip_telemetry_points (trip_id, timestamp);

CREATE TABLE telemetry_ingestion_batches (
    idempotency_key VARCHAR(64) PRIMARY KEY,
    trip_id UUID NOT NULL REFERENCES trips(order_id) ON DELETE CASCADE,
    driver_id UUID NOT NULL REFERENCES drivers(driver_id),
    payload_sha256 VARCHAR(64) NOT NULL,
    accepted_points INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (accepted_points > 0 AND accepted_points <= 10)
);

CREATE INDEX ix_telemetry_batches_trip_created
    ON telemetry_ingestion_batches (trip_id, created_at);

CREATE TABLE driver_ledgers (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES trips(order_id),
    driver_id UUID NOT NULL REFERENCES drivers(driver_id),
    amount NUMERIC(20, 2) NOT NULL,
    transaction_type TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ix_driver_ledgers_order
    ON driver_ledgers (order_id, created_at);

CREATE TABLE processed_idempotency_keys (
    key TEXT PRIMARY KEY,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE driver_auth_secrets (
    driver_id UUID PRIMARY KEY REFERENCES drivers(driver_id) ON DELETE CASCADE,
    secret_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (length(trim(secret_key)) > 0)
);

CREATE TABLE communication_threads (
    thread_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_type VARCHAR(16) NOT NULL DEFAULT 'direct'
        CHECK (thread_type IN ('direct', 'group')),
    title VARCHAR(96) NULL,
    created_by VARCHAR(128) NOT NULL CHECK (length(trim(created_by)) > 0),
    create_idempotency_key VARCHAR(128) NULL,
    creation_payload_sha256 VARCHAR(64) NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'closed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        (create_idempotency_key IS NULL AND creation_payload_sha256 IS NULL)
        OR (create_idempotency_key IS NOT NULL AND creation_payload_sha256 IS NOT NULL)
    ),
    UNIQUE (created_by, create_idempotency_key)
);

CREATE INDEX ix_communication_threads_creator_created
    ON communication_threads (created_by, created_at DESC);

CREATE TABLE communication_participants (
    participant_row_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id UUID NOT NULL REFERENCES communication_threads(thread_id) ON DELETE CASCADE,
    participant_id VARCHAR(128) NOT NULL CHECK (length(trim(participant_id)) > 0),
    participant_role VARCHAR(32) NOT NULL CHECK (length(trim(participant_role)) > 0),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    left_at TIMESTAMPTZ NULL,
    CHECK (left_at IS NULL OR left_at >= joined_at),
    UNIQUE (thread_id, participant_id, participant_role)
);

CREATE INDEX ix_communication_participants_member
    ON communication_participants (participant_id, participant_role, thread_id)
    WHERE left_at IS NULL;

CREATE TABLE communication_messages (
    message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id UUID NOT NULL REFERENCES communication_threads(thread_id) ON DELETE CASCADE,
    message_type VARCHAR(16) NOT NULL DEFAULT 'text'
        CHECK (message_type IN ('text', 'voice_note', 'call_signal')),
    channel VARCHAR(16) NOT NULL CHECK (channel IN ('app', 'sms', 'ussd', 'ble')),
    sender_id VARCHAR(128) NOT NULL CHECK (length(trim(sender_id)) > 0),
    sender_role VARCHAR(32) NOT NULL CHECK (length(trim(sender_role)) > 0),
    recipient_id VARCHAR(128) NULL,
    recipient_role VARCHAR(32) NULL,
    idempotency_key VARCHAR(128) NOT NULL CHECK (length(trim(idempotency_key)) > 0),
    payload_sha256 VARCHAR(64) NOT NULL,
    body TEXT NULL,
    low_bandwidth_summary VARCHAR(160) NULL,
    delivered_at TIMESTAMPTZ NULL,
    delivered_by VARCHAR(128) NULL,
    read_at TIMESTAMPTZ NULL,
    read_by VARCHAR(128) NULL,
    voice_note_duration_seconds SMALLINT NULL,
    voice_note_mime_type VARCHAR(64) NULL,
    attachment_ref VARCHAR(256) NULL,
    locale VARCHAR(35) NULL,
    dialect_tag VARCHAR(35) NULL,
    call_session_id UUID NULL,
    masked_contact_ref VARCHAR(128) NULL,
    call_state VARCHAR(16) NULL
        CHECK (call_state IS NULL OR call_state IN ('initiated', 'ringing', 'connected', 'ended', 'fallback')),
    fallback_channel VARCHAR(16) NULL
        CHECK (fallback_channel IS NULL OR fallback_channel IN ('sms', 'ussd', 'none')),
    fallback_summary VARCHAR(160) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        (recipient_id IS NULL AND recipient_role IS NULL)
        OR (recipient_id IS NOT NULL AND recipient_role IS NOT NULL)
    ),
    CHECK (
        message_type <> 'voice_note'
        OR (
            attachment_ref IS NOT NULL
            AND voice_note_duration_seconds BETWEEN 1 AND 300
            AND voice_note_mime_type LIKE 'audio/%'
        )
    ),
    CHECK (
        message_type <> 'call_signal'
        OR (call_session_id IS NOT NULL AND masked_contact_ref IS NOT NULL AND call_state IS NOT NULL)
    ),
    CHECK (read_at IS NULL OR delivered_at IS NOT NULL)
);

CREATE INDEX ix_communication_messages_thread_created
    ON communication_messages (thread_id, created_at, message_id);
CREATE UNIQUE INDEX uq_communication_messages_sender_idempotency
    ON communication_messages (sender_id, idempotency_key);

CREATE TABLE communication_message_receipts (
    message_id UUID NOT NULL REFERENCES communication_messages(message_id) ON DELETE CASCADE,
    participant_id VARCHAR(128) NOT NULL CHECK (length(trim(participant_id)) > 0),
    participant_role VARCHAR(32) NOT NULL,
    delivered_at TIMESTAMPTZ NULL,
    read_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (message_id, participant_id, participant_role),
    CHECK (read_at IS NULL OR delivered_at IS NOT NULL)
);

CREATE INDEX ix_communication_receipts_participant
    ON communication_message_receipts (participant_id, participant_role, message_id);

CREATE TABLE referral_codes (
    referral_code_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(24) NOT NULL UNIQUE,
    owner_id UUID NOT NULL,
    owner_role VARCHAR(16) NOT NULL CHECK (owner_role IN ('client', 'driver')),
    currency_code CHAR(3) NOT NULL CHECK (currency_code = UPPER(currency_code)),
    reward_amount_minor BIGINT NOT NULL CHECK (reward_amount_minor > 0),
    max_uses INTEGER NULL CHECK (max_uses IS NULL OR max_uses > 0),
    uses_count INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    payload_sha256 VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (uses_count >= 0 AND (max_uses IS NULL OR uses_count <= max_uses))
);

CREATE INDEX ix_referral_codes_owner
    ON referral_codes (owner_id, owner_role, created_at DESC);

CREATE TABLE referral_attributions (
    attribution_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referral_code_id UUID NOT NULL REFERENCES referral_codes(referral_code_id),
    referrer_id UUID NOT NULL,
    referrer_role VARCHAR(16) NOT NULL CHECK (referrer_role IN ('client', 'driver')),
    referred_id UUID NOT NULL,
    referred_role VARCHAR(16) NOT NULL CHECK (referred_role IN ('client', 'driver')),
    currency_code CHAR(3) NOT NULL CHECK (currency_code = UPPER(currency_code)),
    reward_amount_minor BIGINT NOT NULL CHECK (reward_amount_minor > 0),
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'rewarded', 'rejected')),
    qualifying_order_id UUID NULL REFERENCES ride_orders(order_id),
    attributed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    qualified_at TIMESTAMPTZ NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    payload_sha256 VARCHAR(64) NOT NULL,
    CHECK (referrer_id <> referred_id),
    CHECK (
        (status = 'pending' AND qualifying_order_id IS NULL AND qualified_at IS NULL)
        OR (status = 'rewarded' AND qualifying_order_id IS NOT NULL AND qualified_at IS NOT NULL)
        OR (status = 'rejected' AND qualified_at IS NOT NULL)
    ),
    UNIQUE (referred_id, referred_role)
);

CREATE INDEX ix_referral_attributions_code_created
    ON referral_attributions (referral_code_id, attributed_at DESC);
CREATE INDEX ix_referral_attributions_status
    ON referral_attributions (status, attributed_at);

CREATE TABLE referral_rewards (
    reward_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attribution_id UUID NOT NULL UNIQUE
        REFERENCES referral_attributions(attribution_id),
    rewardee_id UUID NOT NULL,
    rewardee_role VARCHAR(16) NOT NULL CHECK (rewardee_role IN ('client', 'driver')),
    currency_code CHAR(3) NOT NULL CHECK (currency_code = UPPER(currency_code)),
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
    ledger_transaction_id UUID NULL UNIQUE
        REFERENCES ledger_transactions(ledger_transaction_id),
    status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'posted')),
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    payload_sha256 VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    posted_at TIMESTAMPTZ NULL,
    CHECK (
        (status = 'pending' AND ledger_transaction_id IS NULL AND posted_at IS NULL)
        OR (status = 'posted' AND ledger_transaction_id IS NOT NULL AND posted_at IS NOT NULL)
    )
);

CREATE INDEX ix_referral_rewards_recipient_created
    ON referral_rewards (rewardee_id, rewardee_role, created_at DESC);

CREATE TABLE support_tickets (
    ticket_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submitter_id UUID NOT NULL,
    submitter_role VARCHAR(16) NOT NULL CHECK (submitter_role IN ('client', 'driver')),
    order_id UUID NULL REFERENCES ride_orders(order_id),
    category VARCHAR(24) NOT NULL
        CHECK (category IN ('trip', 'payment', 'safety', 'pickup', 'driver', 'app', 'dispute', 'other')),
    priority VARCHAR(12) NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
    channel VARCHAR(8) NOT NULL DEFAULT 'app' CHECK (channel IN ('app', 'sms', 'ussd')),
    subject VARCHAR(120) NOT NULL CHECK (length(trim(subject)) > 0),
    description VARCHAR(2000) NOT NULL CHECK (length(trim(description)) > 0),
    assigned_to_id VARCHAR(128) NULL,
    assigned_to_role VARCHAR(16) NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ NULL,
    closed_at TIMESTAMPTZ NULL,
    CHECK (
        (assigned_to_id IS NULL AND assigned_to_role IS NULL)
        OR (assigned_to_id IS NOT NULL AND assigned_to_role IN ('admin', 'operator'))
    ),
    CHECK (status <> 'resolved' OR resolved_at IS NOT NULL),
    CHECK (status <> 'closed' OR closed_at IS NOT NULL),
    UNIQUE (submitter_id, idempotency_key)
);

CREATE INDEX ix_support_tickets_submitter_status
    ON support_tickets (submitter_id, submitter_role, status, updated_at DESC);
CREATE INDEX ix_support_tickets_order_created
    ON support_tickets (order_id, created_at DESC);

CREATE TABLE support_ticket_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES support_tickets(ticket_id) ON DELETE CASCADE,
    actor_id VARCHAR(128) NOT NULL,
    actor_role VARCHAR(16) NOT NULL CHECK (actor_role IN ('client', 'driver', 'admin', 'operator')),
    from_status VARCHAR(20) NULL
        CHECK (from_status IS NULL OR from_status IN ('open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
    to_status VARCHAR(20) NOT NULL
        CHECK (to_status IN ('open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
    comment VARCHAR(500) NULL,
    channel VARCHAR(8) NOT NULL CHECK (channel IN ('app', 'sms', 'ussd')),
    idempotency_key VARCHAR(128) NOT NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (ticket_id, idempotency_key)
);

CREATE INDEX ix_support_ticket_events_ticket_created
    ON support_ticket_events (ticket_id, created_at, event_id);

CREATE TABLE trip_reviews (
    review_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES ride_orders(order_id),
    reviewer_id UUID NOT NULL,
    reviewer_role VARCHAR(16) NOT NULL CHECK (reviewer_role IN ('client', 'driver')),
    reviewee_id UUID NOT NULL,
    reviewee_role VARCHAR(16) NOT NULL CHECK (reviewee_role IN ('client', 'driver')),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    review_text VARCHAR(1000) NULL,
    public_consent BOOLEAN NOT NULL DEFAULT FALSE,
    idempotency_key VARCHAR(128) NOT NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (reviewer_id <> reviewee_id),
    UNIQUE (order_id, reviewer_id, reviewer_role),
    UNIQUE (reviewer_id, idempotency_key)
);

CREATE INDEX ix_trip_reviews_reviewee_public
    ON trip_reviews (reviewee_id, reviewee_role, rating)
    WHERE public_consent = TRUE;

CREATE OR REPLACE VIEW public_trust_signal_summaries AS
SELECT
    reviewee_id,
    reviewee_role,
    COUNT(*)::INTEGER AS rating_count,
    ROUND(AVG(rating)::NUMERIC, 1) AS average_rating
FROM trip_reviews
WHERE public_consent = TRUE
GROUP BY reviewee_id, reviewee_role
HAVING COUNT(*) >= 5;

CREATE OR REPLACE FUNCTION set_row_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION ensure_balanced_posted_ledger_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    affected_transaction_id UUID;
    parent_status ledger_transaction_status;
    transaction_balance BIGINT;
BEGIN
    affected_transaction_id := COALESCE(NEW.ledger_transaction_id, OLD.ledger_transaction_id);

    SELECT status
    INTO parent_status
    FROM ledger_transactions
    WHERE ledger_transaction_id = affected_transaction_id;

    IF parent_status <> 'posted' THEN
        RETURN NULL;
    END IF;

    SELECT COALESCE(SUM(
        CASE entry_side
            WHEN 'credit' THEN amount_minor
            ELSE -amount_minor
        END
    ), 0)
    INTO transaction_balance
    FROM ledger_entries
    WHERE ledger_transaction_id = affected_transaction_id;

    IF transaction_balance <> 0 THEN
        RAISE EXCEPTION 'Posted ledger transaction % is not balanced', affected_transaction_id;
    END IF;

    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION apply_ledger_entry_balance_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    parent_status ledger_transaction_status;
    signed_delta BIGINT;
BEGIN
    SELECT status
    INTO parent_status
    FROM ledger_transactions
    WHERE ledger_transaction_id = NEW.ledger_transaction_id;

    IF parent_status <> 'posted' THEN
        RETURN NEW;
    END IF;

    signed_delta := CASE NEW.entry_side
        WHEN 'debit' THEN -NEW.amount_minor
        ELSE NEW.amount_minor
    END;

    UPDATE ledger_accounts
    SET current_balance_minor = current_balance_minor + signed_delta,
        updated_at = NOW()
    WHERE ledger_account_id = NEW.ledger_account_id;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION sync_driver_state_from_order()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    is_open_driver_order BOOLEAN;
BEGIN
    IF NEW.active_driver_id IS NULL THEN
        RETURN NEW;
    END IF;

    is_open_driver_order := NEW.status IN ('assigned', 'en_route_pickup', 'in_trip', 'completed');

    INSERT INTO driver_states (
        driver_id,
        active_order_id,
        availability_status,
        active_order_status,
        current_h3_cell,
        lockout_reason,
        predictive_window_open,
        last_tracker_update_at
    )
    VALUES (
        NEW.active_driver_id,
        CASE WHEN is_open_driver_order THEN NEW.order_id ELSE NULL END,
        CASE WHEN is_open_driver_order THEN 'locked' ELSE 'available' END,
        CASE WHEN is_open_driver_order THEN NEW.status ELSE NULL END,
        NEW.destination_h3_cell,
        CASE WHEN is_open_driver_order THEN 'Driver cannot view or receive new offers until the active order is settled or predictive thresholds open the window.' ELSE NULL END,
        FALSE,
        NOW()
    )
    ON CONFLICT (driver_id) DO UPDATE
    SET active_order_id = EXCLUDED.active_order_id,
        availability_status = EXCLUDED.availability_status,
        active_order_status = EXCLUDED.active_order_status,
        lockout_reason = EXCLUDED.lockout_reason,
        last_tracker_update_at = NOW(),
        updated_at = NOW();

    IF NEW.status = 'settled' THEN
        UPDATE driver_states
        SET active_order_id = NULL,
            active_order_status = NULL,
            availability_status = 'available',
            predictive_window_open = FALSE,
            lockout_reason = NULL,
            Time_To_Complete = NULL,
            Km_Remained = NULL,
            last_tracker_update_at = NOW(),
            updated_at = NOW()
        WHERE driver_id = NEW.active_driver_id;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION refresh_driver_state_split_balances()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    settled_driver_id UUID;
BEGIN
    SELECT ro.active_driver_id
    INTO settled_driver_id
    FROM ledger_transactions lt
    JOIN ride_orders ro ON ro.order_id = lt.order_id
    WHERE lt.ledger_transaction_id = NEW.ledger_transaction_id
      AND lt.transaction_type IN ('trip_settlement', 'mileage_settlement');

    IF settled_driver_id IS NULL THEN
        RETURN NEW;
    END IF;

    UPDATE driver_states ds
    SET driver_split_ledger_balance_minor = COALESCE(driver_balances.driver_balance_minor, 0),
        kona_corporate_split_ledger_balance_minor = COALESCE(kona_balances.kona_balance_minor, 0),
        updated_at = NOW()
    FROM (
        SELECT la.driver_id, SUM(la.current_balance_minor) AS driver_balance_minor
        FROM ledger_accounts la
        WHERE la.account_type = 'driver_cashout'
        GROUP BY la.driver_id
    ) AS driver_balances,
    (
        SELECT ro.active_driver_id AS driver_id, COALESCE(SUM(le.amount_minor), 0) AS kona_balance_minor
        FROM ledger_entries le
        JOIN ledger_transactions lt ON lt.ledger_transaction_id = le.ledger_transaction_id
        JOIN ledger_accounts la ON la.ledger_account_id = le.ledger_account_id
        JOIN ride_orders ro ON ro.order_id = lt.order_id
        WHERE lt.transaction_type IN ('trip_settlement', 'mileage_settlement')
          AND lt.status = 'posted'
          AND la.account_type = 'platform_treasury'
          AND le.entry_side = 'credit'
        GROUP BY ro.active_driver_id
    ) AS kona_balances
    WHERE ds.driver_id = settled_driver_id
      AND ds.driver_id = driver_balances.driver_id
      AND ds.driver_id = kona_balances.driver_id;

    UPDATE driver_states ds
    SET driver_split_ledger_balance_minor = COALESCE(driver_balances.driver_balance_minor, 0),
        kona_corporate_split_ledger_balance_minor = 0,
        updated_at = NOW()
    FROM (
        SELECT la.driver_id, SUM(la.current_balance_minor) AS driver_balance_minor
        FROM ledger_accounts la
        WHERE la.account_type = 'driver_cashout'
        GROUP BY la.driver_id
    ) AS driver_balances
    WHERE ds.driver_id = settled_driver_id
      AND ds.driver_id = driver_balances.driver_id
      AND NOT EXISTS (
          SELECT 1
          FROM ledger_entries le
          JOIN ledger_transactions lt ON lt.ledger_transaction_id = le.ledger_transaction_id
          JOIN ledger_accounts la ON la.ledger_account_id = le.ledger_account_id
          JOIN ride_orders ro ON ro.order_id = lt.order_id
          WHERE lt.transaction_type IN ('trip_settlement', 'mileage_settlement')
            AND lt.status = 'posted'
            AND la.account_type = 'platform_treasury'
            AND le.entry_side = 'credit'
            AND ro.active_driver_id = ds.driver_id
      );

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_mileage_rate_snapshot_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Mileage rate snapshots are immutable';
END;
$$;

CREATE OR REPLACE VIEW driver_state_object AS
SELECT
    ds.driver_id,
    JSONB_BUILD_OBJECT(
        'Driver_Id', ds.driver_id,
        'Active_Order_Id', ds.active_order_id,
        'Availability_Status', ds.availability_status,
        'Active_Order_Status', ds.active_order_status,
        'Current_H3_Cell', ds.current_h3_cell,
        'Time_To_Complete', ds.Time_To_Complete,
        'Km_Remained', ds.Km_Remained,
        'Predictive_Time_Threshold_Minutes', ds.predictive_time_threshold_minutes,
        'Predictive_Km_Threshold', ds.predictive_km_threshold,
        'Predictive_Window_Open', ds.predictive_window_open,
        'Driver_Split_Ledger_Balance_Minor', ds.driver_split_ledger_balance_minor,
        'KONA_Corporate_Split_Ledger_Balance_Minor', ds.kona_corporate_split_ledger_balance_minor,
        'Lockout_Reason', ds.lockout_reason,
        'Last_Tracker_Update_At', ds.last_tracker_update_at
    ) AS driver_state
FROM driver_states ds;

CREATE OR REPLACE VIEW eligible_order_allocation_drivers AS
SELECT
    ds.driver_id,
    ds.current_h3_cell,
    ds.availability_status,
    ds.predictive_window_open,
    ds.Time_To_Complete,
    ds.Km_Remained,
    CASE
        WHEN ds.availability_status = 'available' THEN 'fallback_hexagon'
        WHEN ds.availability_status = 'predictive_eligible'
             AND ds.predictive_window_open = TRUE
             AND ds.Time_To_Complete <= ds.predictive_time_threshold_minutes
             AND ds.Km_Remained <= ds.predictive_km_threshold THEN 'predictive_window'
        ELSE NULL
    END AS allocation_mode
FROM driver_states ds
WHERE ds.availability_status IN ('available', 'predictive_eligible');

CREATE TRIGGER trg_clients_updated_at
BEFORE UPDATE ON clients
FOR EACH ROW
EXECUTE FUNCTION set_row_updated_at();

CREATE TRIGGER trg_drivers_updated_at
BEFORE UPDATE ON drivers
FOR EACH ROW
EXECUTE FUNCTION set_row_updated_at();

CREATE TRIGGER trg_ledger_accounts_updated_at
BEFORE UPDATE ON ledger_accounts
FOR EACH ROW
EXECUTE FUNCTION set_row_updated_at();

CREATE TRIGGER trg_ride_orders_updated_at
BEFORE UPDATE ON ride_orders
FOR EACH ROW
EXECUTE FUNCTION set_row_updated_at();

CREATE TRIGGER trg_driver_states_updated_at
BEFORE UPDATE ON driver_states
FOR EACH ROW
EXECUTE FUNCTION set_row_updated_at();

CREATE CONSTRAINT TRIGGER trg_ledger_transaction_balanced_on_entries
AFTER INSERT OR UPDATE OR DELETE ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION ensure_balanced_posted_ledger_transaction();

CREATE CONSTRAINT TRIGGER trg_ledger_transaction_balanced_on_transactions
AFTER UPDATE OF status ON ledger_transactions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (NEW.status = 'posted')
EXECUTE FUNCTION ensure_balanced_posted_ledger_transaction();

CREATE TRIGGER trg_apply_ledger_entry_balance_change
AFTER INSERT ON ledger_entries
FOR EACH ROW
EXECUTE FUNCTION apply_ledger_entry_balance_change();

CREATE TRIGGER trg_sync_driver_state_from_order
AFTER INSERT OR UPDATE OF active_driver_id, status ON ride_orders
FOR EACH ROW
WHEN (NEW.active_driver_id IS NOT NULL)
EXECUTE FUNCTION sync_driver_state_from_order();

CREATE TRIGGER trg_refresh_driver_state_split_balances
AFTER INSERT ON ledger_entries
FOR EACH ROW
EXECUTE FUNCTION refresh_driver_state_split_balances();

CREATE TRIGGER trg_mileage_rate_snapshots_immutable
BEFORE UPDATE OR DELETE ON mileage_rate_snapshots
FOR EACH ROW
EXECUTE FUNCTION prevent_mileage_rate_snapshot_mutation();