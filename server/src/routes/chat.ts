import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { resolveMatch } from '../db/matchStats.js';
import { moderateChatMessage } from '../ai/moderation.js';
import { wsHub } from '../ws/hub.js';
import {
  checkMemoryRateLimit,
  checkSharedRateLimit,
  clearMemoryRateLimits
} from '../lib/rateLimit.js';

export const chatRouter = Router();

const CHAT_MAX_MSGS = 5;
const CHAT_WINDOW_MS = 10_000;

export function checkChatRateLimit(userId: string, nowMs = Date.now()) {
  return checkMemoryRateLimit(`krikbuzz:rl:chat:${userId}`, CHAT_MAX_MSGS, CHAT_WINDOW_MS, nowMs);
}

export function clearChatRateLimitState(): void {
  clearMemoryRateLimits();
}

chatRouter.get('/:id/chat', async (req, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const { rows } = await pool.query(
      `SELECT id, match_id, user_id, user_name, user_role, text, created_at
       FROM chat_messages
       WHERE match_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [match.id]
    );

    res.json({
      messages: rows.reverse().map((r) => ({
        id: Number(r.id),
        matchId: String(r.match_id),
        userId: String(r.user_id),
        userName: String(r.user_name),
        userRole: String(r.user_role),
        text: String(r.text),
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at)
      }))
    });
  } catch (err) {
    console.error('Get chat error:', err);
    res.status(500).json({ error: 'Failed to load chat messages' });
  }
});

chatRouter.post('/:id/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const { text } = req.body as { text?: unknown };
    if (typeof text !== 'string' || text.trim().length === 0 || text.trim().length > 500) {
      res.status(400).json({ error: 'Message text must be between 1 and 500 characters' });
      return;
    }

    // Enforce 5-per-10s rate limit BEFORE calling Gemini moderation so burst spam returns 429
    // and never wastes AI quota (moderation still fails closed with 503 if Gemini is down).
    const rate = await checkSharedRateLimit('chat', req.user!.sub, CHAT_MAX_MSGS, CHAT_WINDOW_MS, true);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds ?? 2));
      res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${rate.retryAfterSeconds}s.`
      });
      return;
    }

    const cleanText = text.trim();
    const moderation = await moderateChatMessage(cleanText);
    if (!moderation.allowed) {
      const status = moderation.unavailable ? 503 : 422;
      res.status(status).json({
        error: moderation.reason || 'Message blocked by AI moderation due to abusive content.'
      });
      return;
    }

    const { rows } = await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, user_id, user_name, user_role, text, created_at`,
      [match.id, req.user!.sub, req.user!.name, req.user!.role, cleanText]
    );

    const row = rows[0];
    const message = {
      id: Number(row.id),
      matchId: String(row.match_id),
      userId: String(row.user_id),
      userName: String(row.user_name),
      userRole: String(row.user_role),
      text: String(row.text),
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
    };

    await wsHub.broadcast({
      type: 'chat',
      matchId: match.id,
      message
    });

    res.status(201).json({ message });
  } catch (err) {
    console.error('Post chat error:', err);
    res.status(500).json({ error: 'Failed to send chat message' });
  }
});
