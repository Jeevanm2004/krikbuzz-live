import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { pool } from './db/pool.js';
import { wsHub } from './ws/hub.js';
import { startDemoSimulator, stopDemoSimulator } from './simulator/engine.js';
import { initWebPush } from './push/webPush.js';

async function main() {
  await runMigrations();
  await runSeed();
  initWebPush();
  await wsHub.initRedis();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live server listening on http://localhost:${config.port}`);
    startDemoSimulator();
  });

  const shutdown = async () => {
    stopDemoSimulator();
    await wsHub.close();
    server.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
