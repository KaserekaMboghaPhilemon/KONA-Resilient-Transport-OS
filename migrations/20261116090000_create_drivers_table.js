exports.up = async function up(knex) {
  if (await knex.schema.hasTable('drivers')) {
    return;
  }

  await knex.schema.createTable('drivers', (table) => {
    table.uuid('driver_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.text('full_name').notNullable();
    table.text('phone_e164').notNullable().unique();
    table.string('home_h3_cell', 16).notNullable();
    table.string('vehicle_tier', 32).nullable();
    table.boolean('is_active').notNullable().defaultTo(true);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
};

exports.down = async function down() {
  // Keep the shared driver table and its records on rollback.
};
