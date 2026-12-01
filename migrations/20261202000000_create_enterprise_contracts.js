exports.up = async function up(knex) {
  await knex.schema.createTable('organizations', (table) => {
    table.uuid('org_id').primary();
    table.text('name').notNullable();
    table.text('org_type').notNullable();
    table.text('contact_phone_e164').notNullable();
    table.text('contact_email').nullable();
    table.text('default_currency_code').notNullable().defaultTo('KES');
    table.boolean('is_active').notNullable().defaultTo(true);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("org_type IN ('enterprise', 'ngo_cbo', 'fleet_partner', 'government')");
    table.check('length(trim(name)) > 0');
    table.check('length(trim(contact_phone_e164)) > 0');
  });

  await knex.schema.createTable('organization_members', (table) => {
    table.uuid('membership_id').primary();
    table.uuid('org_id').notNullable()
      .references('org_id').inTable('organizations').onDelete('CASCADE');
    table.uuid('subject_id').notNullable();
    table.text('subject_role').notNullable();
    table.text('org_role').notNullable();
    table.text('worker_badge_code').nullable();
    table.text('status').notNullable().defaultTo('active');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['org_id', 'subject_id', 'subject_role']);
    table.check("subject_role IN ('client', 'driver', 'admin', 'operator')");
    table.check("org_role IN ('org_admin', 'org_dispatcher', 'org_worker')");
    table.check("status IN ('active', 'suspended')");
  });
  await knex.raw(`
    CREATE INDEX ix_organization_members_subject
      ON organization_members (subject_id, subject_role, status)
  `);

  await knex.schema.createTable('organization_contracts', (table) => {
    table.uuid('contract_id').primary();
    table.uuid('org_id').notNullable()
      .references('org_id').inTable('organizations');
    table.text('contract_code').notNullable().unique();
    table.text('allowance_unit').notNullable();
    table.bigInteger('total_quota').notNullable();
    table.bigInteger('reserved_quota').notNullable().defaultTo(0);
    table.bigInteger('consumed_quota').notNullable().defaultTo(0);
    table.jsonb('allowed_vehicle_tiers').notNullable();
    table.bigInteger('max_per_trip_quota').nullable();
    table.text('status').notNullable().defaultTo('active');
    table.timestamp('starts_at', { useTz: true }).notNullable();
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("allowance_unit IN ('mileage_meters', 'trip_count')");
    table.check('total_quota > 0');
    table.check('reserved_quota >= 0 AND consumed_quota >= 0');
    table.check('reserved_quota + consumed_quota <= total_quota');
    table.check('max_per_trip_quota IS NULL OR max_per_trip_quota > 0');
    table.check("status IN ('draft', 'active', 'exhausted', 'expired', 'suspended')");
    table.check('expires_at > starts_at');
  });
  await knex.raw(`
    CREATE INDEX ix_organization_contracts_org_status
      ON organization_contracts (org_id, status, expires_at)
  `);

  await knex.schema.createTable('organization_access_tokens', (table) => {
    table.uuid('token_id').primary();
    table.uuid('contract_id').notNullable()
      .references('contract_id').inTable('organization_contracts');
    table.uuid('org_id').notNullable()
      .references('org_id').inTable('organizations');
    table.uuid('assigned_membership_id').nullable()
      .references('membership_id').inTable('organization_members');
    table.text('token_hash').notNullable().unique();
    table.text('token_prefix').notNullable();
    table.bigInteger('allocated_quota').nullable();
    table.bigInteger('reserved_quota').notNullable().defaultTo(0);
    table.bigInteger('consumed_quota').notNullable().defaultTo(0);
    table.jsonb('allowed_vehicle_tiers').nullable();
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('revoked_at', { useTz: true }).nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check('allocated_quota IS NULL OR allocated_quota > 0');
    table.check('reserved_quota >= 0 AND consumed_quota >= 0');
    table.check(
      'allocated_quota IS NULL OR reserved_quota + consumed_quota <= allocated_quota',
    );
  });
  await knex.raw(`
    CREATE INDEX ix_organization_access_tokens_contract
      ON organization_access_tokens (contract_id, expires_at, revoked_at)
  `);

  await knex.schema.createTable('organization_token_redemptions', (table) => {
    table.uuid('redemption_id').primary();
    table.uuid('token_id').notNullable()
      .references('token_id').inTable('organization_access_tokens');
    table.uuid('contract_id').notNullable()
      .references('contract_id').inTable('organization_contracts');
    table.uuid('order_id').notNullable();
    table.text('idempotency_key').notNullable().unique();
    table.text('vehicle_tier').notNullable();
    table.bigInteger('reserved_units').notNullable();
    table.bigInteger('settled_units').nullable();
    table.text('status').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check('reserved_units > 0');
    table.check('settled_units IS NULL OR (settled_units >= 0 AND settled_units <= reserved_units)');
    table.check("status IN ('reserved', 'settled', 'released')");
  });
  await knex.raw(`
    CREATE INDEX ix_organization_token_redemptions_order
      ON organization_token_redemptions (order_id, status)
  `);
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('organization_token_redemptions');
  await knex.schema.dropTableIfExists('organization_access_tokens');
  await knex.schema.dropTableIfExists('organization_contracts');
  await knex.schema.dropTableIfExists('organization_members');
  await knex.schema.dropTableIfExists('organizations');
};
