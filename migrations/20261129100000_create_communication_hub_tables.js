async function createTableIfMissing(knex, tableName, callback) {
  if (!(await knex.schema.hasTable(tableName))) {
    await knex.schema.createTable(tableName, callback);
  }
}

exports.up = async function up(knex) {
  await createTableIfMissing(knex, 'communication_threads', (table) => {
    table.uuid('thread_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('thread_type', 16).notNullable().defaultTo('direct');
    table.string('title', 96).nullable();
    table.string('created_by', 128).notNullable();
    table.string('create_idempotency_key', 128).nullable();
    table.string('creation_payload_sha256', 64).nullable();
    table.string('status', 16).notNullable().defaultTo('active');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("thread_type IN ('direct', 'group')");
    table.check("status IN ('active', 'closed')");
    table.check("length(trim(created_by)) > 0");
    table.check(
      '(create_idempotency_key IS NULL AND creation_payload_sha256 IS NULL) OR ' +
      '(create_idempotency_key IS NOT NULL AND creation_payload_sha256 IS NOT NULL)',
    );
    table.unique(['created_by', 'create_idempotency_key']);
  });

  await createTableIfMissing(knex, 'communication_participants', (table) => {
    table.uuid('participant_row_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('thread_id').notNullable()
      .references('communication_threads.thread_id').onDelete('CASCADE');
    table.string('participant_id', 128).notNullable();
    table.string('participant_role', 32).notNullable();
    table.timestamp('joined_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('left_at', { useTz: true }).nullable();
    table.unique(['thread_id', 'participant_id', 'participant_role']);
    table.check('length(trim(participant_id)) > 0');
    table.check('length(trim(participant_role)) > 0');
    table.check('left_at IS NULL OR left_at >= joined_at');
  });

  await createTableIfMissing(knex, 'communication_messages', (table) => {
    table.uuid('message_id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('thread_id').notNullable()
      .references('communication_threads.thread_id').onDelete('CASCADE');
    table.string('message_type', 16).notNullable().defaultTo('text');
    table.string('channel', 16).notNullable();
    table.string('sender_id', 128).notNullable();
    table.string('sender_role', 32).notNullable();
    table.string('recipient_id', 128).nullable();
    table.string('recipient_role', 32).nullable();
    table.string('idempotency_key', 128).notNullable();
    table.string('payload_sha256', 64).notNullable();
    table.text('body').nullable();
    table.string('low_bandwidth_summary', 160).nullable();
    table.timestamp('delivered_at', { useTz: true }).nullable();
    table.string('delivered_by', 128).nullable();
    table.timestamp('read_at', { useTz: true }).nullable();
    table.string('read_by', 128).nullable();
    table.smallint('voice_note_duration_seconds').nullable();
    table.string('voice_note_mime_type', 64).nullable();
    table.string('attachment_ref', 256).nullable();
    table.string('locale', 35).nullable();
    table.string('dialect_tag', 35).nullable();
    table.uuid('call_session_id').nullable();
    table.string('masked_contact_ref', 128).nullable();
    table.string('call_state', 16).nullable();
    table.string('fallback_channel', 16).nullable();
    table.string('fallback_summary', 160).nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.check("message_type IN ('text', 'voice_note', 'call_signal')");
    table.check("channel IN ('app', 'sms', 'ussd', 'ble')");
    table.check(
      '(recipient_id IS NULL AND recipient_role IS NULL) OR ' +
      '(recipient_id IS NOT NULL AND recipient_role IS NOT NULL)',
    );
    table.check('length(trim(sender_id)) > 0 AND length(trim(sender_role)) > 0');
    table.check('length(trim(idempotency_key)) > 0');
    table.check(
      "message_type <> 'voice_note' OR (" +
      'attachment_ref IS NOT NULL AND voice_note_duration_seconds BETWEEN 1 AND 300 ' +
      "AND voice_note_mime_type LIKE 'audio/%')",
    );
    table.check(
      "message_type <> 'call_signal' OR (" +
      'call_session_id IS NOT NULL AND masked_contact_ref IS NOT NULL AND call_state IS NOT NULL)',
    );
    table.check("call_state IS NULL OR call_state IN ('initiated', 'ringing', 'connected', 'ended', 'fallback')");
    table.check("fallback_channel IS NULL OR fallback_channel IN ('sms', 'ussd', 'none')");
    table.check('read_at IS NULL OR delivered_at IS NOT NULL');
  });

  await createTableIfMissing(knex, 'communication_message_receipts', (table) => {
    table.uuid('message_id').notNullable()
      .references('communication_messages.message_id').onDelete('CASCADE');
    table.string('participant_id', 128).notNullable();
    table.string('participant_role', 32).notNullable();
    table.timestamp('delivered_at', { useTz: true }).nullable();
    table.timestamp('read_at', { useTz: true }).nullable();
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.primary(['message_id', 'participant_id', 'participant_role']);
    table.check('length(trim(participant_id)) > 0');
    table.check('read_at IS NULL OR delivered_at IS NOT NULL');
  });

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_communication_threads_creator_created
      ON communication_threads (created_by, created_at DESC)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_communication_participants_member
      ON communication_participants (participant_id, participant_role, thread_id)
      WHERE left_at IS NULL
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_communication_messages_thread_created
      ON communication_messages (thread_id, created_at, message_id)
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_communication_messages_sender_idempotency
      ON communication_messages (sender_id, idempotency_key)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_communication_receipts_participant
      ON communication_message_receipts (participant_id, participant_role, message_id)
  `);
};

exports.down = async function down() {
  // Communication history is retained on rollback.
};
