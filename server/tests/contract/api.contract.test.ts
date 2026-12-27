import http from 'node:http';
import request from 'supertest';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Point contract tests to isolated test database before importing app/pool
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  `postgres://${process.env.USER || 'postgres'}@localhost:5432/krikbuzz_live_test`;
process.env.ENABLE_SIMULATOR = 'false';
process.env.GEMINI_API_KEY = '';
process.env.REDIS_URL = '';

const { createApp } = await import('../../src/app.js');
const { runMigrations } = await import('../../src/db/migrate.js');
const { runSeed } = await import('../../src/db/seed.js');
const { pool } = await import('../../src/db/pool.js');
const { wsHub } = await import('../../src/ws/hub.js');
const { clearChatRateLimitState } = await import('../../src/routes/chat.js');

let server: http.Server;
let baseUrl: string;
let wsBaseUrl: string;
let fanToken = '';
let adminToken = '';

beforeAll(async () => {
  await runMigrations();
  // Reset test tables cleanly so seed is deterministic
  await pool.query(
    'TRUNCATE TABLE push_subscriptions, innings_summaries, chat_messages, predictions, balls, matches, users RESTART IDENTITY CASCADE'
  );
  await runSeed();

  const app = createApp();
  server = http.createServer(app);
  wsHub.attach(server);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await wsHub.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await pool.end();
});

describe('Krikbuzz Live HTTP & WebSocket Contract', () => {
  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await request(baseUrl).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('POST /api/auth/signup enforces fan role even if admin requested & login returns token', async () => {
    const signup = await request(baseUrl).post('/api/auth/signup').send({
      email: 'contractfan@example.com',
      password: 'password123',
      name: 'Contract Fan',
      role: 'admin'
    });
    expect(signup.status).toBe(201);
    expect(typeof signup.body.token).toBe('string');
    expect(signup.body.user.role).toBe('fan');
    fanToken = signup.body.token;

    const badLogin = await request(baseUrl).post('/api/auth/login').send({
      email: 'contractfan@example.com',
      password: 'wrong-password'
    });
    expect(badLogin.status).toBe(401);

    const adminLogin = await request(baseUrl).post('/api/auth/login').send({
      email: 'admin@krikbuzz.live',
      password: 'admin12345'
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');
    adminToken = adminLogin.body.token;
  });

  it('GET /api/matches and GET /api/matches/:id/balls?since=<seq> return ordered balls', async () => {
    const matchesRes = await request(baseUrl).get('/api/matches');
    expect(matchesRes.status).toBe(200);
    expect(Array.isArray(matchesRes.body.matches)).toBe(true);
    expect(matchesRes.body.matches.some((m: { id: string }) => m.id === 'demo')).toBe(true);

    const ballsRes = await request(baseUrl).get('/api/matches/demo/balls?since=90');
    expect(ballsRes.status).toBe(200);
    const balls = ballsRes.body.balls as Array<{ seq: number }>;
    expect(balls.length).toBeGreaterThan(0);
    for (let i = 0; i < balls.length; i++) {
      expect(balls[i].seq).toBeGreaterThan(90);
      if (i > 0) expect(balls[i].seq).toBeGreaterThan(balls[i - 1].seq);
    }
  });

  it('WS /ws?matchId=demo&since=<seq> replays missed balls in order before live simulated ball', async () => {
    const allRes = await request(baseUrl).get('/api/matches/demo/balls?since=0');
    const allBalls = allRes.body.balls as Array<{ seq: number }>;
    const maxSeq = allBalls[allBalls.length - 1].seq;
    const since = maxSeq - 3;

    const received: Array<{ type: string; seq?: number }> = [];

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=${since}`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for WS replay + live ball'));
      }, 5000);

      let triggeredLive = false;
      ws.on('message', async (raw) => {
        const msg = JSON.parse(String(raw)) as { type: string; seq?: number };
        received.push(msg);

        // Once 3 replayed balls arrive, trigger admin simulate for a live ball
        if (!triggeredLive && received.filter((m) => m.type === 'ball').length === 3) {
          triggeredLive = true;
          await request(baseUrl)
            .post('/api/matches/demo/simulate')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ action: 'ball', outcome: { runs: 4 } });
        }

        if (received.filter((m) => m.type === 'ball').length >= 4) {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const ballMsgs = received.filter((m) => m.type === 'ball');
    expect(ballMsgs.length).toBe(4);
    expect(ballMsgs[0].seq).toBe(since + 1);
    expect(ballMsgs[1].seq).toBe(since + 2);
    expect(ballMsgs[2].seq).toBe(since + 3);
    expect(ballMsgs[3].seq).toBe(since + 4);
  });

  it('Predictions lock when over starts, allow 1 per fan per over, score 10/3 pts, and update leaderboard', async () => {
    // Over 1 has already started (demo starts at 15.4 -> over 16)
    const lockedRes = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 16, bucket: '6-10' });
    expect(lockedRes.status).toBe(409);

    // Predict Over 17 (not started yet)
    const okRes = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 17, bucket: '6-10' });
    expect(okRes.status).toBe(201);

    // Duplicate prediction for same over blocked
    const dupRes = await request(baseUrl)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 17, bucket: '11+' });
    expect(dupRes.status).toBe(409);

    // Concurrent double-prediction race for Over 18: DB UNIQUE constraint guarantees exactly one 201 and one 409
    const [race1, race2] = await Promise.all([
      request(baseUrl)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: 18, bucket: '0-5' }),
      request(baseUrl)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: 18, bucket: '11+' })
    ]);
    expect([race1.status, race2.status].sort()).toEqual([201, 409]);

    // Complete Over 16 (remaining 2 legal balls) and Over 17 (6 legal balls of 1 run each => 6 runs => "6-10" => 10 pts!)
    for (let i = 0; i < 2; i++) {
      await request(baseUrl)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'ball', outcome: { runs: 1 } });
    }
    for (let i = 0; i < 6; i++) {
      await request(baseUrl)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'ball', outcome: { runs: 1 } });
    }

    const lbRes = await request(baseUrl).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard.length).toBeGreaterThan(0);
    const fanEntry = lbRes.body.leaderboard.find(
      (r: { name: string }) => r.name === 'Contract Fan'
    );
    expect(fanEntry).toBeDefined();
    expect(fanEntry.points).toBe(10);
    expect(fanEntry.exactHits).toBe(1);
  });

  it('Chat enforces moderation (422 on abuse) and rate limit (5 msgs / 10s -> 429)', async () => {
    clearChatRateLimitState();

    const abuseRes = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'You are a fucking loser' });
    expect(abuseRes.status).toBe(422);

    // Rate limiter runs BEFORE Gemini moderation so burst spam returns 429 and protects AI quota.
    // Reset limiter between the standalone 422 moderation check and the 5-msg burst test.
    clearChatRateLimitState();
    for (let i = 0; i < 5; i++) {
      const ok = await request(baseUrl)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great boundary #${i + 1}!` });
      expect(ok.status).toBe(201);
    }

    const limited = await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Sixth message should be rate limited' });
    expect(limited.status).toBe(429);

    // Burst spam of abusive text must also hit 429 after 5 attempts (no AI quota waste)
    clearChatRateLimitState();
    const spamStatuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const s = await request(baseUrl)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: 'You are a fucking idiot' });
      spamStatuses.push(s.status);
    }
    expect(spamStatuses).toEqual([422, 422, 422, 422, 422, 429]);
  });

  it('POST /api/matches/:id/ask answers grounded questions and refuses out-of-scope', async () => {
    const groundedRes = await request(baseUrl)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(groundedRes.status).toBe(200);
    expect(groundedRes.body.grounded).toBe(true);
    expect(typeof groundedRes.body.answer).toBe('string');

    const refusedRes = await request(baseUrl)
      .post('/api/matches/demo/ask')
      .send({ question: "Who will win next year's World Cup?" });
    expect(refusedRes.status).toBe(200);
    expect(refusedRes.body.grounded).toBe(false);
  });

  it('POST /api/matches/:id/simulate enforces admin-only role', async () => {
    const unauth = await request(baseUrl).post('/api/matches/demo/simulate').send({ action: 'ball' });
    expect(unauth.status).toBe(401);

    const fanAttempt = await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ action: 'ball' });
    expect(fanAttempt.status).toBe(403);

    const adminAttempt = await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'ball', outcome: { runs: 6 } });
    expect(adminAttempt.status).toBe(200);
    expect(adminAttempt.body.ball.runs).toBe(6);
  });

  it('Web Push (VAPID) exposes public key and persists/removes match subscriptions', async () => {
    const keyRes = await request(baseUrl).get('/api/push/vapid-public-key');
    expect(keyRes.status).toBe(200);
    expect(keyRes.body.enabled).toBe(true);
    expect(typeof keyRes.body.publicKey).toBe('string');
    expect(keyRes.body.publicKey.length).toBeGreaterThan(20);

    const badSub = await request(baseUrl)
      .post('/api/matches/demo/push/subscribe')
      .send({ endpoint: 'not-a-url' });
    expect(badSub.status).toBe(400);

    const subPayload = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/contract-test-endpoint',
      keys: {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg'
      }
    };
    const subRes = await request(baseUrl)
      .post('/api/matches/demo/push/subscribe')
      .send(subPayload);
    expect(subRes.status).toBe(201);
    expect(subRes.body.subscribed).toBe(true);

    // Idempotent re-subscribe
    const dupRes = await request(baseUrl)
      .post('/api/matches/demo/push/subscribe')
      .send(subPayload);
    expect(dupRes.status).toBe(201);

    const unsubRes = await request(baseUrl)
      .post('/api/matches/demo/push/unsubscribe')
      .send({ endpoint: subPayload.endpoint });
    expect(unsubRes.status).toBe(200);
    expect(unsubRes.body.subscribed).toBe(false);
  });
});
