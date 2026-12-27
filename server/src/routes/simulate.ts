import { Router } from 'express';
import { requireAdmin, type AuthenticatedRequest } from '../auth/middleware.js';
import { pool } from '../db/pool.js';
import { resolveMatch } from '../db/matchStats.js';
import { simulateNextBall, type ForcedBallOutcome } from '../simulator/engine.js';
import { wsHub } from '../ws/hub.js';

export const simulateRouter = Router();

simulateRouter.post('/:id/simulate', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const body = (req.body || {}) as {
      action?: 'ball' | 'over' | 'reset' | 'pause' | 'resume';
      outcome?: ForcedBallOutcome;
    };

    const action = body.action || 'ball';

    if (action === 'pause' || action === 'resume') {
      const paused = action === 'pause';
      await pool.query(`UPDATE matches SET simulator_paused = $1, updated_at = NOW() WHERE id = $2`, [
        paused,
        match.id
      ]);
      res.json({ status: 'ok', simulatorPaused: paused });
      return;
    }

    if (action === 'reset') {
      await pool.query(`DELETE FROM balls WHERE match_id = $1`, [match.id]);
      await pool.query(`DELETE FROM innings_summaries WHERE match_id = $1`, [match.id]);
      await pool.query(`DELETE FROM predictions WHERE match_id = $1`, [match.id]);
      await pool.query(
        `UPDATE matches SET status = 'live', current_innings = 1, updated_at = NOW() WHERE id = $1`,
        [match.id]
      );
      await wsHub.broadcast({ type: 'match_reset', matchId: match.id });
      const first = await simulateNextBall(match.id);
      res.json({ status: 'ok', action: 'reset', balls: [first.ball] });
      return;
    }

    if (action === 'over') {
      const balls = [];
      for (let i = 0; i < 6; i++) {
        const result = await simulateNextBall(match.id);
        balls.push(result.ball);
      }
      res.json({ status: 'ok', action: 'over', balls });
      return;
    }

    const result = await simulateNextBall(match.id, body.outcome);
    res.json({
      status: 'ok',
      action: 'ball',
      ball: result.ball
    });
  } catch (err) {
    console.error('Simulate error:', err);
    res.status(500).json({ error: 'Simulation failed' });
  }
});
