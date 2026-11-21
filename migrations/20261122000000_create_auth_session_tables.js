async function tableHasColumns(knex, tableName, columns) {
  if (!(await knex.schema.hasTable(tableName))) {
    return false;
  }
  const missing = [];
  for (const column of columns) {
    if (!(await knex.schema.hasColumn(tableName, column))) {
      missing.push(column);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Existing table "${tableName}" is missing required columns: ${missing.join(', ')}.`,
    );
  }
  return true;
}

exports.up = async function up(knex) {
  if (!(await tableHasColumns(knex, 'auth_refresh_families', [
    'family_id', 'user_id', 'role', 'device_id', 'revoked_at', 'created_at', 'expires_at',
  ]))) {
    await knex.schema.createTable('auth_refresh_families', (table) => {
      table.uuid('family_id').primary();
      table.string('user_id', 128).notNullable();
      table.string('role', 32).notNullable();
      table.string('device_id', 128).nullable();
      table.timestamp('revoked_at', { useTz: true }).nullable();
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('expires_at', { useTz: true }).notNullable();
    });
  }
  await knex.raw(
    'CREATE INDEX IF NOT EXISTS ix_auth_refresh_families_user_created ON auth_refresh_families (user_id, created_at)',
  );

  if (!(await tableHasColumns(knex, 'auth_refresh_tokens', [
    'token_hash', 'family_id', 'generation', 'consumed_at', 'revoked_at', 'created_at', 'expires_at',
  ]))) {
    await knex.schema.createTable('auth_refresh_tokens', (table) => {
      table.string('token_hash', 64).primary();
      table.uuid('family_id').notNullable()
        .references('family_id').inTable('auth_refresh_families').onDelete('CASCADE');
      table.integer('generation').notNullable();
      table.timestamp('consumed_at', { useTz: true }).nullable();
      table.timestamp('revoked_at', { useTz: true }).nullable();
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('expires_at', { useTz: true }).notNullable();
      table.unique(['family_id', 'generation']);
    });
  }
  await knex.raw(
    'CREATE INDEX IF NOT EXISTS ix_auth_refresh_tokens_family_generation ON auth_refresh_tokens (family_id, generation)',
  );

  if (!(await tableHasColumns(knex, 'auth_revoked_access_tokens', [
    'jti', 'family_id', 'revoked_at', 'expires_at',
  ]))) {
    await knex.schema.createTable('auth_revoked_access_tokens', (table) => {
      table.string('jti', 128).primary();
      table.uuid('family_id').notNullable();
      table.timestamp('revoked_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('expires_at', { useTz: true }).notNullable();
    });
  }
};

exports.down = async function down() {
  // Auth session tables may contain active sessions; retain them on rollback.
};
