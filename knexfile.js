const path = require('node:path');
const fs = require('node:fs');
const { loadEnvFile } = require('node:process');

const envFilePath = path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
  loadEnvFile(envFilePath);
}

const config = {
  client: 'pg',
  connection: process.env.DATABASE_URL,
  pool: { min: 0, max: 10 },
  migrations: {
    directory: path.join(__dirname, 'migrations'),
    tableName: 'knex_migrations',
    loadExtensions: ['.js'],
  },
};

module.exports = {
  development: config,
  production: config,
};
