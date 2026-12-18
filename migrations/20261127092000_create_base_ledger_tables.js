exports.up = async function up(knex) {
  const driverAvailabilityType = await knex.raw(
    "SELECT to_regtype('driver_availability_status') IS NOT NULL AS exists",
  );
  if (!driverAvailabilityType.rows[0].exists) {
    await knex.raw(`
      CREATE TYPE driver_availability_status AS ENUM (
        'offline',
        'available',
        'locked',
        'predictive_eligible'
      )
    `);
  }

  if (!(await knex.schema.hasTable('clients'))) {
    await knex.schema.createTable('clients', (table) => {
      table.uuid('client_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.text('full_name').notNullable();
      table.text('phone_e164').notNullable().unique();
      table.specificType('default_currency_code', 'CHAR(3)').notNullable();
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.check('default_currency_code = UPPER(default_currency_code)');
    });
  }

  if (!(await knex.schema.hasTable('ledger_accounts'))) {
    const hasClients = await knex.schema.hasTable('clients');
    const hasDrivers = await knex.schema.hasTable('drivers');

    await knex.schema.createTable('ledger_accounts', (table) => {
      table.uuid('ledger_account_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      table.specificType('account_type', 'ledger_account_type').notNullable();
      table.specificType('currency_code', 'CHAR(3)').notNullable();

      const clientId = table.uuid('client_id').nullable();
      if (hasClients) {
        clientId.references('client_id').inTable('clients');
      }

      const driverId = table.uuid('driver_id').nullable();
      if (hasDrivers) {
        driverId.references('driver_id').inTable('drivers');
      }

      table.text('account_name').notNullable();
      table.bigInteger('current_balance_minor').notNullable().defaultTo(0);
      table.boolean('is_active').notNullable().defaultTo(true);
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.check('currency_code = UPPER(currency_code)');
      table.check(
        "(account_type = 'client_payment_node' AND client_id IS NOT NULL AND driver_id IS NULL) OR " +
        "(account_type IN ('driver_storage_wallet', 'driver_cashout') AND client_id IS NULL AND driver_id IS NOT NULL) OR " +
        "(account_type = 'platform_treasury' AND client_id IS NULL AND driver_id IS NULL) OR " +
        "(account_type = 'mileage_token_liability' AND client_id IS NOT NULL AND driver_id IS NULL)",
        undefined,
        'ck_ledger_accounts_owner_by_type',
      );
    });

    await knex.raw(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_client_payment_node
      ON ledger_accounts (client_id, currency_code, account_type)
      WHERE account_type = 'client_payment_node'
    `);
    await knex.raw(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_driver_storage_wallet
      ON ledger_accounts (driver_id, currency_code, account_type)
      WHERE account_type = 'driver_storage_wallet'
    `);
    await knex.raw(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_driver_cashout
      ON ledger_accounts (driver_id, currency_code, account_type)
      WHERE account_type = 'driver_cashout'
    `);
    await knex.raw(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_platform_treasury
      ON ledger_accounts (currency_code, account_type)
      WHERE account_type = 'platform_treasury'
    `);
    await knex.raw(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_mileage_token_liability
      ON ledger_accounts (client_id, currency_code)
      WHERE account_type = 'mileage_token_liability'
    `);
  }

  if (!(await knex.schema.hasTable('ledger_transactions'))) {
    const hasRideOrders = await knex.schema.hasTable('ride_orders');
    const hasBookingEscrows = await knex.schema.hasTable('booking_escrows');

    await knex.schema.createTable('ledger_transactions', (table) => {
      table.uuid('ledger_transaction_id').primary().defaultTo(knex.raw('gen_random_uuid()'));

      const orderId = table.uuid('order_id').nullable();
      if (hasRideOrders) {
        orderId.references('order_id').inTable('ride_orders');
      }

      const escrowId = table.uuid('escrow_id').nullable();
      if (hasBookingEscrows) {
        escrowId.references('escrow_id').inTable('booking_escrows');
      }

      table.specificType('transaction_type', 'ledger_transaction_type').notNullable();
      table.specificType('status', 'ledger_transaction_status').notNullable().defaultTo('draft');
      table.specificType('currency_code', 'CHAR(3)').notNullable();
      table.text('external_reference').nullable().unique();
      table.text('description').notNullable();
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('posted_at', { useTz: true }).nullable();
      table.timestamp('reversed_at', { useTz: true }).nullable();
      table.check('currency_code = UPPER(currency_code)');
    });
  }

  if (!(await knex.schema.hasTable('ledger_entries'))) {
    const hasLedgerTransactions = await knex.schema.hasTable('ledger_transactions');
    const hasLedgerAccounts = await knex.schema.hasTable('ledger_accounts');

    await knex.schema.createTable('ledger_entries', (table) => {
      table.uuid('ledger_entry_id').primary().defaultTo(knex.raw('gen_random_uuid()'));

      const ledgerTransactionId = table.uuid('ledger_transaction_id').notNullable();
      if (hasLedgerTransactions) {
        ledgerTransactionId.references('ledger_transaction_id')
          .inTable('ledger_transactions').onDelete('CASCADE');
      }

      const ledgerAccountId = table.uuid('ledger_account_id').notNullable();
      if (hasLedgerAccounts) {
        ledgerAccountId.references('ledger_account_id').inTable('ledger_accounts');
      }

      table.specificType('entry_side', 'ledger_entry_side').notNullable();
      table.bigInteger('amount_minor').notNullable();
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.check('amount_minor > 0');
    });

    await knex.raw(`
      CREATE INDEX IF NOT EXISTS ix_ledger_entries_transaction
      ON ledger_entries (ledger_transaction_id)
    `);
    await knex.raw(`
      CREATE INDEX IF NOT EXISTS ix_ledger_entries_account
      ON ledger_entries (ledger_account_id, created_at DESC)
    `);
  }

  if (!(await knex.schema.hasTable('driver_states'))) {
    const hasDrivers = await knex.schema.hasTable('drivers');
    const hasRideOrders = await knex.schema.hasTable('ride_orders');

    await knex.schema.createTable('driver_states', (table) => {
      const driverId = table.uuid('driver_id').primary();
      if (hasDrivers) {
        driverId.references('driver_id').inTable('drivers');
      }

      const activeOrderId = table.uuid('active_order_id').nullable().unique();
      if (hasRideOrders) {
        activeOrderId.references('order_id').inTable('ride_orders');
      }

      table.specificType('availability_status', 'driver_availability_status')
        .notNullable().defaultTo('offline');
      table.specificType('active_order_status', 'order_status').nullable();
      table.string('current_h3_cell', 16).notNullable();
      table.decimal('time_to_complete', 8, 2).nullable();
      table.decimal('km_remained', 8, 3).nullable();
      table.decimal('predictive_time_threshold_minutes', 8, 2).notNullable().defaultTo(8);
      table.decimal('predictive_km_threshold', 8, 3).notNullable().defaultTo(3);
      table.boolean('predictive_window_open').notNullable().defaultTo(false);
      table.bigInteger('driver_split_ledger_balance_minor').notNullable().defaultTo(0);
      table.bigInteger('kona_corporate_split_ledger_balance_minor').notNullable().defaultTo(0);
      table.text('lockout_reason').nullable();
      table.timestamp('last_tracker_update_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.check('time_to_complete IS NULL OR time_to_complete >= 0');
      table.check('km_remained IS NULL OR km_remained >= 0');
      table.check(
        '(active_order_id IS NULL AND active_order_status IS NULL) OR ' +
        '(active_order_id IS NOT NULL AND active_order_status IS NOT NULL)',
      );
    });

    await knex.raw(`
      CREATE INDEX IF NOT EXISTS ix_driver_states_allocation_window
      ON driver_states (availability_status, predictive_window_open, current_h3_cell)
    `);
  }
};

exports.down = async function down() {
  // Keep the shared ledger tables and records on rollback.
};
