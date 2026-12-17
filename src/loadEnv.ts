import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';

const envFilePath = resolve(__dirname, '..', '.env');

if (existsSync(envFilePath)) {
  loadEnvFile(envFilePath);
}
