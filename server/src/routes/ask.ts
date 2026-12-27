import { Router } from 'express';
import { pool } from '../db/pool.js';
import { computeInningsScorecard, mapBallRow, resolveMatch } from '../db/matchStats.js';
import { askMatchQuestion } from '../ai/askMatch.js';
import { checkSharedRateLimit } from '../lib/rateLimit.js';

export const askRouter = Router();

const ASK_MAX_REQUESTS = 15;
const ASK_WINDOW_MS = 60_000;

askRouter.post('/:id/ask', async (req, res) => {
  try {
    const clientKey = req.ip || req.socket.remoteAddress || 'anon';
    const rate = await checkSharedRateLimit('ask', clientKey, ASK_MAX_REQUESTS, ASK_WINDOW_MS, true);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds ?? 5));
      res.status(429).json({
        error: `Ask AI rate limit exceeded (max ${ASK_MAX_REQUESTS} questions per minute). Retry in ${rate.retryAfterSeconds}s.`
      });
      return;
    }

    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const { question } = req.body as { question?: unknown };
    if (typeof question !== 'string' || question.trim().length === 0 || question.trim().length > 400) {
      res.status(400).json({ error: 'question must be a non-empty string (max 400 characters)' });
      return;
    }

    const { rows: ballRows } = await pool.query(
      `SELECT * FROM balls WHERE match_id = $1 ORDER BY seq ASC`,
      [match.id]
    );
    const allBalls = ballRows.map(mapBallRow);

    const innings1 = computeInningsScorecard(
      1,
      allBalls,
      match.team_a,
      match.team_b,
      match.batting_order.innings1,
      match.overs_limit
    );
    const innings2 =
      match.current_innings === 2 || allBalls.some((b) => b.innings === 2)
        ? computeInningsScorecard(
            2,
            allBalls,
            match.team_b,
            match.team_a,
            match.batting_order.innings2,
            match.overs_limit
          )
        : null;

    const result = await askMatchQuestion(question.trim(), {
      match,
      innings1,
      innings2,
      allBalls
    });

    res.json({
      answer: result.answer,
      grounded: result.grounded
    });
  } catch (err) {
    console.error('Ask match error:', err);
    res.status(500).json({ error: 'Failed to answer match question' });
  }
});
