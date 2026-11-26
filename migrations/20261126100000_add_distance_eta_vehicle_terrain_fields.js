const DRIVER_COLUMNS = {
  vehicle_tier: (table) => table.string('vehicle_tier', 32).nullable(),
};

const ORDER_COLUMNS = {
  requested_vehicle_tier: (table) => table.string('requested_vehicle_tier', 32).nullable(),
  pickup_latitude: (table) => table.decimal('pickup_latitude', 10, 7).nullable(),
  pickup_longitude: (table) => table.decimal('pickup_longitude', 10, 7).nullable(),
  pickup_location_updated_at: (table) => table.timestamp('pickup_location_updated_at', { useTz: true }).nullable(),
  destination_latitude: (table) => table.decimal('destination_latitude', 10, 7).nullable(),
  destination_longitude: (table) => table.decimal('destination_longitude', 10, 7).nullable(),
  destination_location_updated_at: (table) => table.timestamp('destination_location_updated_at', { useTz: true }).nullable(),
  terrain_type: (table) => table.string('terrain_type', 16).nullable(),
  terrain_factor: (table) => table.decimal('terrain_factor', 5, 3).nullable(),
  confirmed_vehicle_tier: (table) => table.string('confirmed_vehicle_tier', 32).nullable(),
  pickup_confirmed_at: (table) => table.timestamp('pickup_confirmed_at', { useTz: true }).nullable(),
  pickup_distance_meters: (table) => table.decimal('pickup_distance_meters', 12, 2).nullable(),
  pickup_eta_seconds: (table) => table.integer('pickup_eta_seconds').nullable(),
  pickup_eta_calculated_at: (table) => table.timestamp('pickup_eta_calculated_at', { useTz: true }).nullable(),
  ble_homing_active: (table) => table.boolean('ble_homing_active').nullable(),
};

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
  await addMissingColumns(knex, 'drivers', DRIVER_COLUMNS);
  await addMissingColumns(knex, 'ride_orders', ORDER_COLUMNS);
};

exports.down = async function down() {
  // Keep additive dispatch and ETA metadata on rollback; it may already be populated.
};
