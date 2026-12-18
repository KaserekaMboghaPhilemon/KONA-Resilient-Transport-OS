exports.up = async function up(knex) {
  const accountTypeResult = await knex.raw(
    "SELECT to_regtype('ledger_account_type') IS NOT NULL AS exists",
  );
  if (!accountTypeResult.rows[0].exists) {
    await knex.raw(`
      CREATE TYPE ledger_account_type AS ENUM (
        'client_payment_node',
        'driver_storage_wallet',
        'driver_cashout',
        'platform_treasury',
        'mileage_token_liability'
      )
    `);
  }

  const transactionTypeResult = await knex.raw(
    "SELECT to_regtype('ledger_transaction_type') IS NOT NULL AS exists",
  );
  if (!transactionTypeResult.rows[0].exists) {
    await knex.raw(`
      CREATE TYPE ledger_transaction_type AS ENUM (
        'booking_lock',
        'trip_settlement',
        'booking_reversal',
        'manual_adjustment',
        'mileage_purchase',
        'mileage_settlement',
        'referral_reward'
      )
    `);
  }

  const transactionStatusResult = await knex.raw(
    "SELECT to_regtype('ledger_transaction_status') IS NOT NULL AS exists",
  );
  if (!transactionStatusResult.rows[0].exists) {
    await knex.raw(`
      CREATE TYPE ledger_transaction_status AS ENUM (
        'draft',
        'posted',
        'reversed'
      )
    `);
  }

  const entrySideResult = await knex.raw(
    "SELECT to_regtype('ledger_entry_side') IS NOT NULL AS exists",
  );
  if (!entrySideResult.rows[0].exists) {
    await knex.raw(`
      CREATE TYPE ledger_entry_side AS ENUM (
        'debit',
        'credit'
      )
    `);
  }
};

exports.down = async function down() {
  // Keep the shared ledger enum types on rollback.
};
