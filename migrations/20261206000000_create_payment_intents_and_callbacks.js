exports.up = async function up(knex) {
  await knex.schema.createTable('payment_intents', (table) => {
    table.uuid('intent_id').primary();
    table.text('idempotency_key').notNullable().unique();
    table.text('purpose').notNullable();
    table.text('payment_method').notNullable();
    table.uuid('payer_id').notNullable();
    table.text('payer_role').notNullable();
    table.text('payer_phone_e164').nullable();
    table.uuid('order_id').nullable();
    table.bigInteger('amount_minor').notNullable();
    table.text('currency').notNullable().defaultTo('KES');
    table.text('provider').notNullable().defaultTo('mpesa_daraja');
    table.text('checkout_request_id').nullable().unique();
    table.text('merchant_request_id').nullable();
    table.text('provider_receipt_number').nullable().unique();
    table.text('account_reference').notNullable().unique();
    table.text('status').notNullable().defaultTo('initiated');
    table.text('result_code').nullable();
    table.text('result_desc').nullable();
    table.jsonb('metadata').notNullable().defaultTo(knex.raw("'{}'::jsonb"));
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("purpose IN ('trip_fare', 'mileage_topup', 'wallet_topup', 'enterprise_topup')");
    table.check(
      "payment_method IN ('mpesa_stk', 'mpesa_c2b', 'enterprise_token', 'prepaid_mileage', 'cash')",
    );
    table.check("payer_role IN ('client', 'driver', 'guest', 'admin', 'operator')");
    table.check('amount_minor > 0');
    table.check(
      "status IN ('initiated', 'pending_provider', 'succeeded', 'failed', 'cancelled', 'expired', 'refunded')",
    );
  });
  await knex.raw(`
    CREATE INDEX ix_payment_intents_payer_status_created
      ON payment_intents (payer_id, status, created_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX ix_payment_intents_status_created
      ON payment_intents (status, created_at)
  `);

  await knex.schema.createTable('payment_callback_events', (table) => {
    table.uuid('event_id').primary();
    table.text('dedupe_key').notNullable().unique();
    table.text('channel').notNullable();
    table.text('checkout_request_id').nullable();
    table.text('provider_receipt_number').nullable();
    table.text('result_code').notNullable();
    table.jsonb('raw_payload').notNullable();
    table.timestamp('processed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check(
      "channel IN ('stk_callback', 'c2b_validation', 'c2b_confirmation', 'stk_query')",
    );
  });
  await knex.raw(`
    CREATE INDEX ix_payment_callback_events_checkout
      ON payment_callback_events (checkout_request_id)
  `);
  await knex.raw(`
    CREATE INDEX ix_payment_callback_events_receipt
      ON payment_callback_events (provider_receipt_number)
  `);
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('payment_callback_events');
  await knex.schema.dropTableIfExists('payment_intents');
};
