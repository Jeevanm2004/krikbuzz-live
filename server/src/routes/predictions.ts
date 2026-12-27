import { Router } from 'express';
import { pool } from '../db/pool.js';
import { optionalAuth, requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { resolveMatch, type PredictionBucket } from '../db/matchStats.js';

export const predictionsRouter = Router();

const VALID_BUCKETS = new Set<PredictionBucket>(['0-5', '6-10', '11+']);

predictionsRouter.get('/:id/predictions', optionalAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    if (!req.user) {
      res.json({ predictions: [] });
      return;
    }

    const { rows } = await pool.query(
      `SELECT id, match_id, innings, over_number, bucket, actual_runs, actual_bucket, points, scored_at, created_at
       FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY innings ASC, over_number ASC`,
      [match.id, req.user.sub]
    );

    res.json({
      predictions: rows.map((r) => ({
        id: Number(r.id),
        matchId: String(r.match_id),
        innings: Number(r.innings),
        over: Number(r.over_number),
        bucket: String(r.bucket),
        actualRuns: r.actual_runs !== null ? Number(r.actual_runs) : null,
        actualBucket: r.actual_bucket ? String(r.actual_bucket) : null,
        points: r.points !== null ? Number(r.points) : null,
        scoredAt: r.scored_at,
        createdAt: r.created_at
      }))
    });
  } catch (err) {
    console.error('List predictions error:', err);
    res.status(500).json({ error: 'Failed to load predictions' });
  }
});

predictionsRouter.post('/:id/predictions', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const { innings, over, bucket } = req.body as {
      innings?: unknown;
      over?: unknown;
      bucket?: unknown;
    };

    const parsedInnings = Number(innings);
    const parsedOver = Number(over);
    if (parsedInnings !== 1 && parsedInnings !== 2) {
      res.status(400).json({ error: 'innings must be 1 or 2' });
      return;
    }
    if (!Number.isInteger(parsedOver) || parsedOver < 1 || parsedOver > match.overs_limit) {
      res
        .status(400)
        .json({ error: `over must be an integer between 1 and ${match.overs_limit}` });
      return;
    }
    if (typeof bucket !== 'string' || !VALID_BUCKETS.has(bucket as PredictionBucket)) {
      res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", "11+"' });
      return;
    }

    if (match.status === 'completed' || parsedInnings < match.current_innings) {
      res.status(409).json({ error: 'Over has already completed; predictions are locked' });
      return;
    }

    // Locked as soon as ANY ball of that (innings, over) has been bowled
    const { rows: startedRows } = await pool.query(
      `SELECT 1 FROM balls WHERE match_id = $1 AND innings = $2 AND over_number = $3 LIMIT 1`,
      [match.id, parsedInnings, parsedOver]
    );
    if (startedRows.length > 0) {
      res.status(409).json({
        error: `Over ${parsedOver} (Innings ${parsedInnings}) has already started; predictions are locked`
      });
      return;
    }

    const { rows: existingPred } = await pool.query(
      `SELECT id FROM predictions WHERE match_id = $1 AND user_id = $2 AND innings = $3 AND over_number = $4`,
      [match.id, req.user!.sub, parsedInnings, parsedOver]
    );
    if (existingPred.length > 0) {
      res.status(409).json({
        error: `Max 1 prediction per fan per over (already predicted Over ${parsedOver})`
      });
      return;
    }

    const { rows: inserted } = await pool.query(
      `INSERT INTO predictions (match_id, user_id, innings, over_number, bucket)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, innings, over_number, bucket, created_at`,
      [match.id, req.user!.sub, parsedInnings, parsedOver, bucket]
    );

    const p = inserted[0];
    res.status(201).json({
      prediction: {
        id: Number(p.id),
        matchId: String(p.match_id),
        innings: Number(p.innings),
        over: Number(p.over_number),
        bucket: String(p.bucket),
        points: null,
        createdAt: p.created_at
      }
    });
  } catch (err: unknown) {
    // Handle unique violation race safely
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === '23505') {
      res.status(409).json({ error: 'Max 1 prediction per fan per over' });
      return;
    }
    console.error('Create prediction error:', err);
    res.status(500).json({ error: 'Failed to submit prediction' });
  }
});

predictionsRouter.get('/:id/leaderboard', async (req, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const { rows } = await pool.query(
      `SELECT
         u.id AS user_id,
         u.name,
         COALESCE(SUM(p.points), 0)::int AS points,
         COUNT(p.id)::int AS predictions_count,
         COUNT(*) FILTER (WHERE p.points = 10)::int AS exact_hits,
         COUNT(*) FILTER (WHERE p.points = 3)::int AS adjacent_hits
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, u.name ASC
       LIMIT 50`,
      [match.id]
    );

    res.json({
      leaderboard: rows.map((r, idx) => ({
        rank: idx + 1,
        userId: String(r.user_id),
        name: String(r.name),
        points: Number(r.points),
        predictionsCount: Number(r.predictions_count),
        exactHits: Number(r.exact_hits),
        adjacentHits: Number(r.adjacent_hits)
      }))
    });
  } catch (err) {
    console.error('Leaderboard error:', err);
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});
