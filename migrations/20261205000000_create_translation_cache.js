exports.up = async function up(knex) {
  await knex.schema.createTable('translation_cache', (table) => {
    table.uuid('cache_id').primary();
    table.text('source_hash').notNullable();
    table.text('source_locale').notNullable();
    table.text('target_locale').notNullable();
    table.text('source_text').notNullable();
    table.text('translated_text').notNullable();
    table.text('provider').notNullable().defaultTo('dictionary_fallback');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(
      ['source_hash', 'source_locale', 'target_locale'],
      'uq_translation_cache_source_locale_target',
    );
  });
  await knex.raw(`
    CREATE INDEX ix_translation_cache_target_source
      ON translation_cache (target_locale, source_locale)
  `);
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('translation_cache');
};
