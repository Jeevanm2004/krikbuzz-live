import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env first, then server/.env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const DEFAULT_JWT_SECRET = 'dev-krikbuzz-secret-change-in-production';
const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || DEFAULT_JWT_SECRET;

if (nodeEnv === 'production' && (!process.env.JWT_SECRET || jwtSecret === DEFAULT_JWT_SECRET)) {
  throw new Error('FATAL: JWT_SECRET must be set to a strong non-default secret in production.');
}

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  databaseUrl:
    process.env.DATABASE_URL ||
    `postgres://${process.env.USER || 'postgres'}@localhost:5432/krikbuzz_live`,
  redisUrl: process.env.REDIS_URL || '',
  jwtSecret,
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
  simulatorIntervalMs: Math.min(Number(process.env.SIMULATOR_INTERVAL_MS || 2500), 3000),
  enableSimulator: process.env.ENABLE_SIMULATOR !== 'false',
  enableSimulatorAi: process.env.ENABLE_SIMULATOR_AI !== 'false',
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:alerts@krikbuzz.live',
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || ''
};
