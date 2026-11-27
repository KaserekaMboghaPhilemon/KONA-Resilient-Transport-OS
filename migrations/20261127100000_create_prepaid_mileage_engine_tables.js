exports.config = { transaction: false };

async function addEnumValue(knex, typeName, value) {
  const result = await knex.raw(
    'SELECT 1 FROM pg_type WHERE typname = ?',
    [typeName],
  );
  if (result.rows.length === 0) {
    throw new Error(`Required PostgreSQL enum "${typeName}" does not exist.`);
  }
  await knex.raw(`ALTER TYPE ${typeName} ADD VALUE IF NOT EXISTS '${value}'`);
}

async function ensureMileageLiabilityAccountConstraint(knex) {
  await knex.raw(`
    DO $$
    DECLARE
      existing_constraint RECORD;
      owner_constraint_exists BOOLEAN;
    BEGIN
      FOR existing_constraint IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'ledger_accounts'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%account_type%'
          AND pg_get_constraintdef(oid) ILIKE '%client_payment_node%'
          AND pg_get_constraintdef(oid) ILIKE '%driver_storage_wallet%'
          AND pg_get_constraintdef(oid) ILIKE '%driver_cashout%'
          AND pg_get_constraintdef(oid) ILIKE '%client_id%'
          AND pg_get_constraintdef(oid) NOT ILIKE '%mileage_token_liability%'
      LOOP
        EXECUTE format('ALTER TABLE ledger_accounts DROP CONSTRAINT %I', existing_constraint.conname);
      END LOOP;

      SELECT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'ledger_accounts'::regclass
          AND conname = 'ck_ledger_accounts_owner_by_type'
      ) INTO owner_constraint_exists;

      IF NOT owner_constraint_exists THEN
        ALTER TABLE ledger_accounts
          ADD CONSTRAINT ck_ledger_accounts_owner_by_type CHECK (
            (
              account_type = 'client_payment_node'
              AND client_id IS NOT NULL
              AND driver_id IS NULL
            ) OR (
              account_type IN ('driver_storage_wallet', 'driver_cashout')
              AND client_id IS NULL
              AND driver_id IS NOT NULL
            ) OR (
              account_type = 'mileage_token_liability'
              AND client_id IS NOT NULL
              AND driver_id IS NULL
            ) OR (
              account_type = 'platform_treasury'
              AND client_id IS NULL
              AND driver_id IS NULL
            )
          );
      END IF;
    END $$;
  `);
}

async function createTableIfMissing(knex, tableName, callback) {
  if (!(await knex.schema.hasTable(tableName))) {
    await knex.schema.createTable(tableName, callback);
  }
}

async function includeMileageSettlementsInDriverState(knex) {
  await knex.raw(`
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
  `);
}

exports.up = async function up(knex) {
  await addEnumValue(knex, 'ledger_account_type', 'mileage_token_liability');
  await addEnumValue(knex, 'ledger_transaction_type', 'mileage_purchase');
  await addEnumValue(knex, 'ledger_transaction_type', 'mileage_settlement');
  await ensureMileageLiabilityAccountConstraint(knex);
  await includeMileageSettlementsInDriverState(knex);

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_mileage_token_liability
      ON ledger_accounts (client_id, currency_code)
      WHERE account_type = 'mileage_token_liability'
  `);

  await createTableIfMissing(knex, 'mileage_wallets', (table) => {
    table.uuid('client_id').notNullable().references('client_id').inTable('clients').onDelete('CASCADE');
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.decimal('balance_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('reserved_km', 14, 3).notNullable().defaultTo(0);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.primary(['client_id', 'currency_code']);
    table.check('balance_km >= 0');
    table.check('reserved_km >= 0');
    table.check('currency_code = UPPER(currency_code)');
  });

  await createTableIfMissing(knex, 'mileage_rate_snapshots', (table) => {
    table.uuid('rate_snapshot_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.decimal('rate_per_km_minor', 20, 6).notNullable();
    table.timestamp('captured_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.string('rate_source', 64).notNullable();
    table.check('rate_per_km_minor > 0');
    table.check('currency_code = UPPER(currency_code)');
  });

  await createTableIfMissing(knex, 'mileage_purchases', (table) => {
    table.uuid('purchase_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('client_id').notNullable().references('clients.client_id');
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.uuid('rate_snapshot_id').notNullable()
      .references('mileage_rate_snapshots.rate_snapshot_id');
    table.decimal('purchased_km', 14, 3).notNullable();
    table.decimal('available_km', 14, 3).notNullable();
    table.decimal('reserved_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('spent_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('cost_recognized_minor', 20, 0).notNullable().defaultTo(0);
    table.bigInteger('amount_minor').notNullable();
    table.uuid('payment_account_id').notNullable().references('ledger_accounts.ledger_account_id');
    table.uuid('ledger_transaction_id').notNullable().unique()
      .references('ledger_transactions.ledger_transaction_id');
    table.string('idempotency_key', 128).notNullable().unique();
    table.timestamp('purchased_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check('purchased_km > 0');
    table.check('available_km >= 0');
    table.check('reserved_km >= 0');
    table.check('spent_km >= 0');
    table.check('available_km + reserved_km + spent_km = purchased_km');
    table.check('amount_minor > 0');
    table.check('cost_recognized_minor >= 0 AND cost_recognized_minor <= amount_minor');
    table.check('currency_code = UPPER(currency_code)');
  });
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_mileage_purchases_available_fifo
      ON mileage_purchases (client_id, currency_code, purchased_at, purchase_id)
      WHERE available_km > 0
  `);

  await createTableIfMissing(knex, 'mileage_reservations', (table) => {
    table.uuid('reservation_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('order_id').notNullable().unique().references('ride_orders.order_id');
    table.uuid('client_id').notNullable().references('clients.client_id');
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.decimal('reserved_km', 14, 3).notNullable();
    table.decimal('consumed_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('released_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('actual_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('shortfall_km', 14, 3).notNullable().defaultTo(0);
    table.bigInteger('payout_amount_minor').notNullable().defaultTo(0);
    table.string('status', 24).notNullable().defaultTo('reserved');
    table.string('idempotency_key', 128).notNullable().unique();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('completed_at', { useTz: true }).nullable();
    table.check('reserved_km > 0');
    table.check('consumed_km >= 0 AND consumed_km <= reserved_km');
    table.check('released_km >= 0 AND consumed_km + released_km <= reserved_km');
    table.check('actual_km >= 0 AND shortfall_km >= 0');
    table.check('payout_amount_minor >= 0');
    table.check("status IN ('reserved', 'in_progress', 'settled', 'cancelled', 'shortfall_pending')");
  });

  await createTableIfMissing(knex, 'mileage_reservation_lots', (table) => {
    table.uuid('reservation_id').notNullable()
      .references('mileage_reservations.reservation_id').onDelete('CASCADE');
    table.uuid('purchase_id').notNullable().references('mileage_purchases.purchase_id');
    table.decimal('reserved_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('additional_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('consumed_reserved_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('consumed_additional_km', 14, 3).notNullable().defaultTo(0);
    table.decimal('released_km', 14, 3).notNullable().defaultTo(0);
    table.bigInteger('cost_recognized_minor').notNullable().defaultTo(0);
    table.primary(['reservation_id', 'purchase_id']);
    table.check('reserved_km >= 0 AND additional_km >= 0');
    table.check('consumed_reserved_km >= 0 AND consumed_reserved_km + released_km <= reserved_km');
    table.check('consumed_additional_km >= 0 AND consumed_additional_km <= additional_km');
    table.check('released_km >= 0 AND cost_recognized_minor >= 0');
  });

  await createTableIfMissing(knex, 'mileage_deductions', (table) => {
    table.uuid('deduction_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('reservation_id').notNullable()
      .references('mileage_reservations.reservation_id');
    table.uuid('order_id').notNullable().references('ride_orders.order_id');
    table.decimal('actual_km', 14, 3).notNullable();
    table.decimal('incremental_km', 14, 3).notNullable();
    table.decimal('deducted_km', 14, 3).notNullable();
    table.decimal('shortfall_km', 14, 3).notNullable();
    table.boolean('shortfall_detected').notNullable();
    table.string('phase', 16).notNullable();
    table.string('settlement_status', 24).notNullable();
    table.bigInteger('payout_amount_minor').notNullable().defaultTo(0);
    table.smallint('driver_share_bps').nullable();
    table.smallint('kona_commission_bps').nullable();
    table.uuid('ledger_transaction_id').nullable()
      .references('ledger_transactions.ledger_transaction_id');
    table.string('idempotency_key', 128).notNullable().unique();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check('actual_km >= 0 AND incremental_km >= 0');
    table.check('deducted_km >= 0 AND shortfall_km >= 0');
    table.check('payout_amount_minor >= 0');
    table.check("phase IN ('progress', 'complete')");
    table.check("settlement_status IN ('deducted', 'settled', 'shortfall_pending')");
  });
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_mileage_deductions_order_created
      ON mileage_deductions (order_id, created_at, deduction_id)
  `);

  await createTableIfMissing(knex, 'mileage_deduction_lots', (table) => {
    table.uuid('deduction_id').notNullable()
      .references('mileage_deductions.deduction_id').onDelete('CASCADE');
    table.uuid('purchase_id').notNullable().references('mileage_purchases.purchase_id');
    table.decimal('deducted_km', 14, 3).notNullable();
    table.bigInteger('value_minor').notNullable();
    table.primary(['deduction_id', 'purchase_id']);
    table.check('deducted_km > 0 AND value_minor >= 0');
  });

  await createTableIfMissing(knex, 'mileage_idempotency_keys', (table) => {
    table.string('idempotency_key', 128).primary();
    table.string('operation_type', 32).notNullable();
    table.string('payload_sha256', 64).notNullable();
    table.uuid('result_id').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.raw(`
    CREATE OR REPLACE FUNCTION prevent_mileage_rate_snapshot_mutation()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    BEGIN
      RAISE EXCEPTION 'Mileage rate snapshots are immutable';
    END;
    $$
  `);
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_mileage_rate_snapshots_immutable'
          AND NOT tgisinternal
      ) THEN
        CREATE TRIGGER trg_mileage_rate_snapshots_immutable
        BEFORE UPDATE OR DELETE ON mileage_rate_snapshots
        FOR EACH ROW EXECUTE FUNCTION prevent_mileage_rate_snapshot_mutation();
      END IF;
    END $$;
  `);
};

exports.down = async function down() {
  // Keep purchase, reservation, deduction and posted journal history on rollback.
};
