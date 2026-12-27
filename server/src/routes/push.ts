import { Router } from 'express';
import { optionalAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { pool } from '../db/pool.js';
import { resolveMatch } from '../db/matchStats.js';
import { getVapidPublicKey } from '../push/webPush.js';

export const pushRouter = Router();

pushRouter.get('/push/vapid-public-key', (_req, res) => {
  const publicKey = getVapidPublicKey();
  res.json({
    enabled: Boolean(publicKey),
    publicKey
  });
});

pushRouter.post('/matches/:id/push/subscribe', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const body = req.body as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    const p256dh = typeof body?.keys?.p256dh === 'string' ? body.keys.p256dh.trim() : '';
    const auth = typeof body?.keys?.auth === 'string' ? body.keys.auth.trim() : '';

    if (!endpoint || !endpoint.startsWith('https://') && !endpoint.startsWith('http://')) {
      res.status(400).json({ error: 'Valid push subscription endpoint URL is required' });
      return;
    }
    if (!p256dh || !auth) {
      res.status(400).json({ error: 'Push subscription keys (p256dh and auth) are required' });
      return;
    }

    await pool.query(
      `INSERT INTO push_subscriptions (match_id, endpoint, p256dh, auth, user_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (match_id, endpoint)
       DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_id = EXCLUDED.user_id`,
      [match.id, endpoint, p256dh, auth, req.user?.sub ?? null]
    );

    res.status(201).json({ subscribed: true, matchId: match.id });
  } catch (err) {
    console.error('Push subscribe error:', err);
    res.status(500).json({ error: 'Failed to save push subscription' });
  }
});

pushRouter.post('/matches/:id/push/unsubscribe', async (req, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const body = req.body as { endpoint?: unknown };
    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({ error: 'Subscription endpoint is required' });
      return;
    }

    await pool.query(
      `DELETE FROM push_subscriptions WHERE match_id = $1 AND endpoint = $2`,
      [match.id, endpoint]
    );

    res.json({ subscribed: false, matchId: match.id });
  } catch (err) {
    console.error('Push unsubscribe error:', err);
    res.status(500).json({ error: 'Failed to remove push subscription' });
  }
});
