exports.up = async function up(knex) {
  const result = await knex.raw(
    "SELECT to_regtype('ledger_account_type') IS NOT NULL AS exists",
  );
  if (result.rows[0].exists) {
    return;
  }

  await knex.raw(`
    CREATE TYPE ledger_account_type AS ENUM (
      'client_payment_node',
      'driver_storage_wallet',
      'driver_cashout',
      'platform_treasury',
      'mileage_token_liability'
    )
  `);
};

exports.down = async function down() {
  // Keep the shared ledger account type on rollback.
};
