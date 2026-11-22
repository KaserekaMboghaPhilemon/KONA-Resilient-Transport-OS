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
  if (!(await tableHasColumns(knex, 'ledger_device_sequences', [
    'driver_id', 'device_id', 'last_device_seq', 'last_row_signature',
    'envelope_version', 'updated_at',
  ]))) {
    await knex.schema.createTable('ledger_device_sequences', (table) => {
      table.uuid('driver_id').notNullable();
      table.string('device_id', 128).notNullable();
      table.bigInteger('last_device_seq').notNullable().defaultTo(0);
      table.text('last_row_signature').nullable();
      table.string('envelope_version', 32).notNullable().defaultTo('ledger-envelope-v1');
      table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.primary(['driver_id', 'device_id']);
      table.check('last_device_seq >= 0');
    });
  }

  if (!(await tableHasColumns(knex, 'ledger_action_receipts', [
    'idempotency_key', 'payload_hash', 'device_id', 'device_seq', 'driver_id',
    'received_at',
  ]))) {
    await knex.schema.createTable('ledger_action_receipts', (table) => {
      table.text('idempotency_key').primary();
      table.string('payload_hash', 64).notNullable();
      table.string('device_id', 128).notNullable();
      table.bigInteger('device_seq').notNullable();
      table.uuid('driver_id').notNullable();
      table.timestamp('received_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.unique(['driver_id', 'device_id', 'device_seq']);
    });
  }
};

exports.down = async function down() {
  // Ledger sequence and replay receipts are audit state; retain them on rollback.
};
