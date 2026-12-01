exports.up = async function up(knex) {
  await knex.schema.createTable('guest_sessions', (table) => {
    table.uuid('guest_session_id').primary();
    table.text('device_id').notNullable();
    table.text('phone_e164').nullable();
    table.text('preferred_locale').notNullable().defaultTo('en');
    table.uuid('active_order_id').nullable();
    table.uuid('converted_client_id').nullable()
      .references('client_id').inTable('clients');
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['device_id', 'expires_at'], 'ix_guest_sessions_device_expiry');
    table.index(['converted_client_id'], 'ix_guest_sessions_converted_client');
  });

  await knex.schema.createTable('account_profiles', (table) => {
    table.uuid('subject_id').notNullable();
    table.text('subject_role').notNullable();
    table.text('preferred_locale').notNullable().defaultTo('en');
    table.text('dialect_tag').nullable();
    table.text('verification_status').notNullable().defaultTo('unverified');
    table.jsonb('metadata_json').notNullable().defaultTo(knex.raw("'{}'::jsonb"));
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.primary(['subject_id', 'subject_role']);
    table.check("subject_role IN ('client', 'driver', 'admin', 'operator')");
    table.check(
      "verification_status IN ('unverified', 'pending', 'verified', 'suspended')",
    );
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('account_profiles');
  await knex.schema.dropTableIfExists('guest_sessions');
};
