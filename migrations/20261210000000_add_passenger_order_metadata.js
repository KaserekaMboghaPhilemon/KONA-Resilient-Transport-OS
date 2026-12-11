async function addMissingColumns(knex, tableName, columns) {
  if (!(await knex.schema.hasTable(tableName))) {
    throw new Error(`Required table "${tableName}" does not exist.`);
  }

  const missingColumns = [];
  for (const [columnName, addColumn] of Object.entries(columns)) {
    if (!(await knex.schema.hasColumn(tableName, columnName))) {
      missingColumns.push(addColumn);
    }
  }

  if (missingColumns.length > 0) {
    await knex.schema.alterTable(tableName, (table) => {
      for (const addColumn of missingColumns) addColumn(table);
    });
  }
}

exports.up = async function up(knex) {
  await addMissingColumns(knex, 'ride_orders', {
    client_request_key: (table) => table.string('client_request_key', 128).nullable(),
    client_request_hash: (table) => table.string('client_request_hash', 64).nullable(),
    pickup_label: (table) => table.string('pickup_label', 160).nullable(),
    destination_label: (table) => table.string('destination_label', 160).nullable(),
    order_mode: (table) => table.string('order_mode', 16).notNullable().defaultTo('NORMAL'),
    estimated_trip_distance_meters: (table) => table.decimal('estimated_trip_distance_meters', 12, 2).nullable(),
    estimated_trip_eta_seconds: (table) => table.integer('estimated_trip_eta_seconds').nullable(),
  });

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ride_orders_client_request
    ON ride_orders (client_id, client_request_key)
  `);
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_ride_orders_order_mode'
      ) THEN
        ALTER TABLE ride_orders
          ADD CONSTRAINT chk_ride_orders_order_mode
          CHECK (order_mode IN ('NORMAL', 'EMERGENCY'))
          NOT VALID;
      END IF;
    END
    $$;
  `);
};

exports.down = async function down() {
  // Keep passenger order metadata to preserve existing quote/order history.
};
