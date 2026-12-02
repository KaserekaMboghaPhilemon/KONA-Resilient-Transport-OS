exports.up = async function up(knex) {
  await knex.schema.createTable('driver_payout_requests', (table) => {
    table.uuid('payout_id').primary();
    table.text('idempotency_key').notNullable().unique();
    table.uuid('driver_id').notNullable();
    table.text('phone_e164').notNullable();
    table.bigInteger('amount_minor').notNullable();
    table.text('currency').notNullable().defaultTo('KES');
    table.text('command_id').notNullable().defaultTo('BusinessPayment');
    table.text('originator_conversation_id').nullable().unique();
    table.text('conversation_id').nullable().unique();
    table.text('transaction_id').nullable().unique();
    table.text('status').notNullable().defaultTo('initiated');
    table.text('result_code').nullable();
    table.text('result_desc').nullable();
    table.text('failure_reason').nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check('amount_minor > 0');
    table.check(
      "command_id IN ('BusinessPayment', 'SalaryPayment', 'PromotionPayment')",
    );
    table.check(
      "status IN ('initiated', 'pending_provider', 'succeeded', 'failed', 'timed_out', 'reversed')",
    );
  });
  await knex.raw(`
    CREATE INDEX ix_driver_payout_requests_driver_status_created
      ON driver_payout_requests (driver_id, status, created_at DESC)
  `);

  await knex.schema.createTable('cash_commission_debts', (table) => {
    table.uuid('debt_id').primary();
    table.uuid('driver_id').notNullable();
    table.uuid('order_id').notNullable();
    table.bigInteger('gross_fare_minor').notNullable();
    table.bigInteger('commission_minor').notNullable();
    table.bigInteger('settled_minor').notNullable().defaultTo(0);
    table.text('status').notNullable().defaultTo('open');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['driver_id', 'order_id'], 'uq_cash_commission_debts_driver_order');
    table.check('gross_fare_minor > 0');
    table.check('commission_minor >= 0');
    table.check('settled_minor >= 0 AND settled_minor <= commission_minor');
    table.check(
      "status IN ('open', 'partially_settled', 'settled', 'waived')",
    );
  });
  await knex.raw(`
    CREATE INDEX ix_cash_commission_debts_driver_status
      ON cash_commission_debts (driver_id, status, created_at)
  `);
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('cash_commission_debts');
  await knex.schema.dropTableIfExists('driver_payout_requests');
};
