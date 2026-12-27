import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(): Promise<void> {
  const localPath = path.resolve(__dirname, 'schema.sql');
  const srcFallback = path.resolve(__dirname, '../../src/db/schema.sql');
  const schemaPath = fs.existsSync(localPath) ? localPath : srcFallback;
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(sql);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  runMigrations()
    .then(() => {
      console.log('Migrations applied successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
