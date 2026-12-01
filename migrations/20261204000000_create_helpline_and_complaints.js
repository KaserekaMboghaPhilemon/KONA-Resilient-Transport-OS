exports.up = async function up(knex) {
  await knex.schema.createTable('helpline_channels', (table) => {
    table.uuid('helpline_id').primary();
    table.text('region_code').notNullable().defaultTo('KE');
    table.text('label').notNullable();
    table.text('channel_type').notNullable();
    table.text('contact_value').notNullable();
    table.jsonb('supported_locales').notNullable();
    table.integer('priority_order').notNullable().defaultTo(1);
    table.boolean('is_24_7').notNullable().defaultTo(true);
    table.boolean('is_active').notNullable().defaultTo(true);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check(
      "channel_type IN ('voice_toll_free', 'sms_shortcode', 'ussd', 'whatsapp', 'in_app_sos')",
    );
    table.check('length(trim(label)) > 0');
    table.check('length(trim(contact_value)) > 0');
  });
  await knex.raw(`
    CREATE INDEX ix_helpline_channels_region_active_priority
      ON helpline_channels (region_code, is_active, priority_order)
  `);

  await knex.schema.createTable('helpline_sessions', (table) => {
    table.uuid('session_id').primary();
    table.uuid('caller_id').notNullable();
    table.text('caller_role').notNullable();
    table.uuid('helpline_id').nullable()
      .references('helpline_id').inTable('helpline_channels');
    table.uuid('order_id').nullable();
    table.text('locale').notNullable().defaultTo('en');
    table.text('urgency').notNullable().defaultTo('standard');
    table.text('status').notNullable().defaultTo('initiated');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("caller_role IN ('client', 'driver', 'guest', 'admin', 'operator')");
    table.check("urgency IN ('standard', 'urgent', 'sos')");
    table.check("status IN ('initiated', 'connected', 'closed')");
  });
  await knex.raw(`
    CREATE INDEX ix_helpline_sessions_caller_created
      ON helpline_sessions (caller_id, caller_role, created_at)
  `);

  await knex.schema.createTable('platform_complaints', (table) => {
    table.uuid('complaint_id').primary();
    table.uuid('complainant_id').notNullable();
    table.text('complainant_role').notNullable();
    table.uuid('against_id').nullable();
    table.text('against_role').nullable();
    table.uuid('order_id').nullable();
    table.text('category').notNullable();
    table.text('severity').notNullable().defaultTo('medium');
    table.text('description').notNullable();
    table.text('source_locale').notNullable().defaultTo('en');
    table.jsonb('evidence_refs').notNullable().defaultTo(knex.raw("'[]'::jsonb"));
    table.text('status').notNullable().defaultTo('submitted');
    table.text('resolution_note').nullable();
    table.uuid('resolved_by').nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("complainant_role IN ('client', 'driver', 'guest', 'admin', 'operator')");
    table.check("against_role IS NULL OR against_role IN ('client', 'driver', 'organization', 'platform')");
    table.check(
      "category IN ('safety', 'fare_dispute', 'misconduct', 'vehicle_condition', 'accessibility', 'contract_dispute', 'other')",
    );
    table.check("severity IN ('low', 'medium', 'high', 'critical')");
    table.check("status IN ('submitted', 'under_review', 'escalated', 'resolved', 'dismissed')");
    table.check('length(trim(description)) > 0');
  });
  await knex.raw(`
    CREATE INDEX ix_platform_complaints_complainant_status_created
      ON platform_complaints (complainant_id, status, created_at)
  `);
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('platform_complaints');
  await knex.schema.dropTableIfExists('helpline_sessions');
  await knex.schema.dropTableIfExists('helpline_channels');
};
