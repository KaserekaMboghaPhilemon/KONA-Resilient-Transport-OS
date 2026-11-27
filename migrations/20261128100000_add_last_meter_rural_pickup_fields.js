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
      for (const addColumn of missingColumns) {
        addColumn(table);
      }
    });
  }
}

exports.up = async function up(knex) {
  await addMissingColumns(knex, 'ride_orders', {
    pickup_anchor_h3_cell: (table) => table.string('pickup_anchor_h3_cell', 16).nullable(),
    pickup_anchor_h3_res: (table) => table.smallint('pickup_anchor_h3_res').nullable(),
    pickup_accuracy_meters: (table) => table.decimal('pickup_accuracy_meters', 8, 2).nullable(),
    pickup_landmark: (table) => table.string('pickup_landmark', 96).nullable(),
    voice_cue_code: (table) => table.string('voice_cue_code', 24).nullable(),
    voice_cue_text: (table) => table.string('voice_cue_text', 96).nullable(),
  });
  await addMissingColumns(knex, 'trip_telemetry_points', {
    accuracy_meters: (table) => table.decimal('accuracy_meters', 8, 2).nullable(),
  });

  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_ride_orders_pickup_anchor_h3_res'
      ) THEN
        ALTER TABLE ride_orders
          ADD CONSTRAINT chk_ride_orders_pickup_anchor_h3_res
          CHECK (pickup_anchor_h3_res IS NULL OR pickup_anchor_h3_res IN (12, 13))
          NOT VALID;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_ride_orders_pickup_accuracy_nonnegative'
      ) THEN
        ALTER TABLE ride_orders
          ADD CONSTRAINT chk_ride_orders_pickup_accuracy_nonnegative
          CHECK (pickup_accuracy_meters IS NULL OR pickup_accuracy_meters >= 0)
          NOT VALID;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_trip_telemetry_accuracy_nonnegative'
      ) THEN
        ALTER TABLE trip_telemetry_points
          ADD CONSTRAINT chk_trip_telemetry_accuracy_nonnegative
          CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0)
          NOT VALID;
      END IF;
    END
    $$;
  `);
};

exports.down = async function down() {
  // Keep additive pickup metadata and telemetry accuracy on rollback.
};
