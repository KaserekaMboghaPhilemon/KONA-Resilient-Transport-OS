exports.config = { transaction: false };

async function addReferralRewardTransactionType(knex) {
  const result = await knex.raw(
    'SELECT 1 FROM pg_type WHERE typname = ?',
    ['ledger_transaction_type'],
  );
  if (result.rows.length === 0) {
    throw new Error('Required PostgreSQL enum "ledger_transaction_type" does not exist.');
  }
  await knex.raw(
    "ALTER TYPE ledger_transaction_type ADD VALUE IF NOT EXISTS 'referral_reward'",
  );
}

async function createTableIfMissing(knex, tableName, callback) {
  if (!(await knex.schema.hasTable(tableName))) {
    await knex.schema.createTable(tableName, callback);
  }
}

exports.up = async function up(knex) {
  await addReferralRewardTransactionType(knex);

  await createTableIfMissing(knex, 'referral_codes', (table) => {
    table.uuid('referral_code_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('code', 24).notNullable().unique();
    table.uuid('owner_id').notNullable();
    table.string('owner_role', 16).notNullable();
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.bigInteger('reward_amount_minor').notNullable();
    table.integer('max_uses').nullable();
    table.integer('uses_count').notNullable().defaultTo(0);
    table.boolean('is_active').notNullable().defaultTo(true);
    table.timestamp('expires_at', { useTz: true }).nullable();
    table.string('idempotency_key', 128).notNullable().unique();
    table.string('payload_sha256', 64).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("owner_role IN ('client', 'driver')");
    table.check('currency_code = UPPER(currency_code)');
    table.check('reward_amount_minor > 0');
    table.check('max_uses IS NULL OR max_uses > 0');
    table.check('uses_count >= 0 AND (max_uses IS NULL OR uses_count <= max_uses)');
  });

  await createTableIfMissing(knex, 'referral_attributions', (table) => {
    table.uuid('attribution_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('referral_code_id').notNullable()
      .references('referral_codes.referral_code_id');
    table.uuid('referrer_id').notNullable();
    table.string('referrer_role', 16).notNullable();
    table.uuid('referred_id').notNullable();
    table.string('referred_role', 16).notNullable();
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.bigInteger('reward_amount_minor').notNullable();
    table.string('status', 16).notNullable().defaultTo('pending');
    table.uuid('qualifying_order_id').nullable().references('ride_orders.order_id');
    table.timestamp('attributed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('qualified_at', { useTz: true }).nullable();
    table.string('idempotency_key', 128).notNullable().unique();
    table.string('payload_sha256', 64).notNullable();
    table.unique(['referred_id', 'referred_role']);
    table.check("referrer_role IN ('client', 'driver')");
    table.check("referred_role IN ('client', 'driver')");
    table.check('referrer_id <> referred_id');
    table.check('currency_code = UPPER(currency_code)');
    table.check('reward_amount_minor > 0');
    table.check("status IN ('pending', 'rewarded', 'rejected')");
    table.check(
      "(status = 'pending' AND qualifying_order_id IS NULL AND qualified_at IS NULL) OR " +
      "(status = 'rewarded' AND qualifying_order_id IS NOT NULL AND qualified_at IS NOT NULL) OR " +
      "(status = 'rejected' AND qualified_at IS NOT NULL)",
    );
  });

  await createTableIfMissing(knex, 'referral_rewards', (table) => {
    table.uuid('reward_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('attribution_id').notNullable().unique()
      .references('referral_attributions.attribution_id');
    table.uuid('rewardee_id').notNullable();
    table.string('rewardee_role', 16).notNullable();
    table.specificType('currency_code', 'CHAR(3)').notNullable();
    table.bigInteger('amount_minor').notNullable();
    table.uuid('ledger_transaction_id').nullable().unique()
      .references('ledger_transactions.ledger_transaction_id');
    table.string('status', 16).notNullable().defaultTo('pending');
    table.string('idempotency_key', 128).notNullable().unique();
    table.string('payload_sha256', 64).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('posted_at', { useTz: true }).nullable();
    table.check("rewardee_role IN ('client', 'driver')");
    table.check('currency_code = UPPER(currency_code)');
    table.check('amount_minor > 0');
    table.check("status IN ('pending', 'posted')");
    table.check(
      "(status = 'pending' AND ledger_transaction_id IS NULL AND posted_at IS NULL) OR " +
      "(status = 'posted' AND ledger_transaction_id IS NOT NULL AND posted_at IS NOT NULL)",
    );
  });

  await createTableIfMissing(knex, 'support_tickets', (table) => {
    table.uuid('ticket_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('submitter_id').notNullable();
    table.string('submitter_role', 16).notNullable();
    table.uuid('order_id').nullable().references('ride_orders.order_id');
    table.string('category', 24).notNullable();
    table.string('priority', 12).notNullable().defaultTo('normal');
    table.string('status', 20).notNullable().defaultTo('open');
    table.string('channel', 8).notNullable().defaultTo('app');
    table.string('subject', 120).notNullable();
    table.string('description', 2000).notNullable();
    table.string('assigned_to_id', 128).nullable();
    table.string('assigned_to_role', 16).nullable();
    table.string('idempotency_key', 128).notNullable();
    table.string('payload_sha256', 64).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('resolved_at', { useTz: true }).nullable();
    table.timestamp('closed_at', { useTz: true }).nullable();
    table.unique(['submitter_id', 'idempotency_key']);
    table.check("submitter_role IN ('client', 'driver')");
    table.check("category IN ('trip', 'payment', 'safety', 'pickup', 'driver', 'app', 'dispute', 'other')");
    table.check("priority IN ('low', 'normal', 'high', 'urgent')");
    table.check(
      "status IN ('open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed')",
    );
    table.check("channel IN ('app', 'sms', 'ussd')");
    table.check('length(trim(subject)) > 0');
    table.check('length(trim(description)) > 0');
    table.check(
      "(assigned_to_id IS NULL AND assigned_to_role IS NULL) OR " +
      "(assigned_to_id IS NOT NULL AND assigned_to_role IN ('admin', 'operator'))",
    );
    table.check("status <> 'resolved' OR resolved_at IS NOT NULL");
    table.check("status <> 'closed' OR closed_at IS NOT NULL");
  });

  await createTableIfMissing(knex, 'support_ticket_events', (table) => {
    table.uuid('event_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('ticket_id').notNullable()
      .references('support_tickets.ticket_id').onDelete('CASCADE');
    table.string('actor_id', 128).notNullable();
    table.string('actor_role', 16).notNullable();
    table.string('from_status', 20).nullable();
    table.string('to_status', 20).notNullable();
    table.string('comment', 500).nullable();
    table.string('channel', 8).notNullable();
    table.string('idempotency_key', 128).notNullable();
    table.string('payload_sha256', 64).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['ticket_id', 'idempotency_key']);
    table.check("actor_role IN ('client', 'driver', 'admin', 'operator')");
    table.check(
      "from_status IS NULL OR from_status IN ('open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed')",
    );
    table.check(
      "to_status IN ('open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed')",
    );
    table.check("channel IN ('app', 'sms', 'ussd')");
  });

  await createTableIfMissing(knex, 'trip_reviews', (table) => {
    table.uuid('review_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('order_id').notNullable().references('ride_orders.order_id');
    table.uuid('reviewer_id').notNullable();
    table.string('reviewer_role', 16).notNullable();
    table.uuid('reviewee_id').notNullable();
    table.string('reviewee_role', 16).notNullable();
    table.smallint('rating').notNullable();
    table.string('review_text', 1000).nullable();
    table.boolean('public_consent').notNullable().defaultTo(false);
    table.string('idempotency_key', 128).notNullable();
    table.string('payload_sha256', 64).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['order_id', 'reviewer_id', 'reviewer_role']);
    table.unique(['reviewer_id', 'idempotency_key']);
    table.check("reviewer_role IN ('client', 'driver')");
    table.check("reviewee_role IN ('client', 'driver')");
    table.check('reviewer_id <> reviewee_id');
    table.check('rating BETWEEN 1 AND 5');
  });

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_referral_codes_owner
      ON referral_codes (owner_id, owner_role, created_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_referral_attributions_code_created
      ON referral_attributions (referral_code_id, attributed_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_referral_attributions_status
      ON referral_attributions (status, attributed_at)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_referral_rewards_recipient_created
      ON referral_rewards (rewardee_id, rewardee_role, created_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_support_tickets_submitter_status
      ON support_tickets (submitter_id, submitter_role, status, updated_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_support_tickets_order_created
      ON support_tickets (order_id, created_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_support_ticket_events_ticket_created
      ON support_ticket_events (ticket_id, created_at, event_id)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_trip_reviews_reviewee_public
      ON trip_reviews (reviewee_id, reviewee_role, rating)
      WHERE public_consent = TRUE
  `);
  await knex.raw(`
    CREATE OR REPLACE VIEW public_trust_signal_summaries AS
    SELECT
      reviewee_id,
      reviewee_role,
      COUNT(*)::INTEGER AS rating_count,
      ROUND(AVG(rating)::NUMERIC, 1) AS average_rating
    FROM trip_reviews
    WHERE public_consent = TRUE
    GROUP BY reviewee_id, reviewee_role
    HAVING COUNT(*) >= 5
  `);
};

exports.down = async function down() {
  // Keep attribution, support, review, and posted ledger history on rollback.
};
