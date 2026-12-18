exports.up = async function up(knex) {
  if (await knex.schema.hasTable('ride_orders')) {
    return;
  }

  const orderStatusType = await knex.raw(
    "SELECT to_regtype('order_status') IS NOT NULL AS exists",
  );
  if (!orderStatusType.rows[0].exists) {
    await knex.raw(`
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
      )
    `);
  }

  const hasClients = await knex.schema.hasTable('clients');
  const hasDrivers = await knex.schema.hasTable('drivers');

  await knex.schema.createTable('ride_orders', (table) => {
    table.uuid('order_id').primary().defaultTo(knex.raw('gen_random_uuid()'));

    const clientId = table.uuid('client_id').notNullable();
    if (hasClients) {
      clientId.references('client_id').inTable('clients');
    }

    const activeDriverId = table.uuid('active_driver_id').nullable();
    if (hasDrivers) {
      activeDriverId.references('driver_id').inTable('drivers');
    }

    table.specificType('status', 'order_status').notNullable().defaultTo('pending_payment');
    table.string('requested_h3_cell', 16).notNullable();
    table.string('destination_h3_cell', 16).notNullable();
    table.string('requested_vehicle_tier', 32).nullable();
    table.decimal('pickup_latitude', 10, 7).nullable();
    table.decimal('pickup_longitude', 10, 7).nullable();
    table.timestamp('pickup_location_updated_at', { useTz: true }).nullable();
    table.string('pickup_anchor_h3_cell', 16).nullable();
    table.smallint('pickup_anchor_h3_res').nullable();
    table.check(
      'pickup_anchor_h3_res IS NULL OR pickup_anchor_h3_res IN (12, 13)',
      undefined,
      'chk_ride_orders_pickup_anchor_h3_res',
    );
    table.decimal('pickup_accuracy_meters', 8, 2).nullable();
    table.check(
      'pickup_accuracy_meters IS NULL OR pickup_accuracy_meters >= 0',
      undefined,
      'chk_ride_orders_pickup_accuracy_nonnegative',
    );
    table.string('pickup_landmark', 96).nullable();
    table.string('voice_cue_code', 24).nullable();
    table.string('voice_cue_text', 96).nullable();
    table.decimal('destination_latitude', 10, 7).nullable();
    table.decimal('destination_longitude', 10, 7).nullable();
    table.timestamp('destination_location_updated_at', { useTz: true }).nullable();
    table.string('terrain_type', 16).nullable();
    table.decimal('terrain_factor', 5, 3).nullable();
    table.string('confirmed_vehicle_tier', 32).nullable();
    table.timestamp('pickup_confirmed_at', { useTz: true }).nullable();
    table.decimal('pickup_distance_meters', 12, 2).nullable();
    table.integer('pickup_eta_seconds').nullable();
    table.timestamp('pickup_eta_calculated_at', { useTz: true }).nullable();
    table.boolean('ble_homing_active').nullable();
    table.bigInteger('quoted_fare_minor').notNullable();
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.smallint('driver_share_bps').notNullable();
    table.smallint('kona_commission_bps').notNullable();
    table.timestamp('booking_confirmed_at', { useTz: true }).nullable();
    table.timestamp('assigned_at', { useTz: true }).nullable();
    table.timestamp('pickup_started_at', { useTz: true }).nullable();
    table.timestamp('trip_started_at', { useTz: true }).nullable();
    table.timestamp('completed_at', { useTz: true }).nullable();
    table.timestamp('settled_at', { useTz: true }).nullable();
    table.timestamp('cancelled_at', { useTz: true }).nullable();
    table.timestamp('expired_at', { useTz: true }).nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

    table.string('client_request_key', 128).nullable();
    table.string('client_request_hash', 64).nullable();
    table.string('pickup_label', 160).nullable();
    table.string('destination_label', 160).nullable();
    table.string('order_mode', 16).notNullable().defaultTo('NORMAL');
    table.check(
      "order_mode IN ('NORMAL', 'EMERGENCY')",
      undefined,
      'chk_ride_orders_order_mode',
    );
    table.decimal('estimated_trip_distance_meters', 12, 2).nullable();
    table.integer('estimated_trip_eta_seconds').nullable();

    table.check('quoted_fare_minor > 0');
    table.check('currency_code = UPPER(currency_code)');
    table.check('driver_share_bps > 0 AND driver_share_bps < 10000');
    table.check('kona_commission_bps > 0 AND kona_commission_bps < 10000');
    table.check('driver_share_bps + kona_commission_bps = 10000');
  });

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_driver_single_open_order
    ON ride_orders (active_driver_id)
    WHERE active_driver_id IS NOT NULL
      AND status IN ('assigned', 'en_route_pickup', 'in_trip', 'completed')
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ride_orders_client_request
    ON ride_orders (client_id, client_request_key)
  `);
};

exports.down = async function down() {
  // Keep the shared ride-order table and its records on rollback.
};
