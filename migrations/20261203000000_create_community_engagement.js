exports.up = async function up(knex) {
  await knex.schema.createTable('platform_subscriptions', (table) => {
    table.uuid('subscription_id').primary();
    table.uuid('subscriber_id').notNullable();
    table.text('subscriber_role').notNullable();
    table.text('topic').notNullable();
    table.text('channel').notNullable();
    table.text('destination').nullable();
    table.text('locale').notNullable().defaultTo('en');
    table.text('status').notNullable().defaultTo('active');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(
      ['subscriber_id', 'subscriber_role', 'topic', 'channel'],
      'uq_platform_subscriptions_subscriber_topic_channel',
    );
    table.check("subscriber_role IN ('client', 'driver', 'guest', 'admin', 'operator')");
    table.check(
      "topic IN ('service_alerts', 'corridor_updates', 'safety_bulletins', 'product_updates', 'promotions')",
    );
    table.check("channel IN ('in_app', 'sms', 'ussd', 'email')");
    table.check("status IN ('active', 'unsubscribed')");
  });
  await knex.raw(`
    CREATE INDEX ix_platform_subscriptions_topic_status
      ON platform_subscriptions (topic, status)
  `);

  await knex.schema.createTable('social_follows', (table) => {
    table.uuid('follow_id').primary();
    table.uuid('follower_id').notNullable();
    table.text('follower_role').notNullable();
    table.uuid('target_id').notNullable();
    table.text('target_type').notNullable();
    table.text('status').notNullable().defaultTo('active');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(
      ['follower_id', 'follower_role', 'target_id', 'target_type'],
      'uq_social_follows_follower_target',
    );
    table.check("follower_role IN ('client', 'driver', 'admin', 'operator')");
    table.check("target_type IN ('driver', 'organization', 'corridor')");
    table.check("status IN ('active', 'unfollowed')");
  });
  await knex.raw(`
    CREATE INDEX ix_social_follows_target_status
      ON social_follows (target_type, target_id, status)
  `);

  await knex.schema.createTable('community_comments', (table) => {
    table.uuid('comment_id').primary();
    table.text('target_type').notNullable();
    table.text('target_id').notNullable();
    table.uuid('parent_comment_id').nullable()
      .references('comment_id').inTable('community_comments').onDelete('SET NULL');
    table.uuid('author_id').notNullable();
    table.text('author_role').notNullable();
    table.text('body').notNullable();
    table.text('source_locale').notNullable().defaultTo('en');
    table.text('status').notNullable().defaultTo('published');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("target_type IN ('corridor', 'announcement', 'driver_profile', 'trip_post')");
    table.check("author_role IN ('client', 'driver', 'admin', 'operator')");
    table.check("status IN ('published', 'flagged', 'hidden')");
    table.check('length(trim(target_id)) > 0');
    table.check('length(trim(body)) > 0');
  });
  await knex.raw(`
    CREATE INDEX ix_community_comments_target_status_created
      ON community_comments (target_type, target_id, status, created_at)
  `);
  await knex.raw(`
    CREATE INDEX ix_community_comments_parent
      ON community_comments (parent_comment_id)
  `);
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('community_comments');
  await knex.schema.dropTableIfExists('social_follows');
  await knex.schema.dropTableIfExists('platform_subscriptions');
};
