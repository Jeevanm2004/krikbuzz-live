import { Router } from 'express';
import { pool } from '../db/pool.js';
import {
  computeInningsScorecard,
  mapBallRow,
  resolveMatch,
  type MatchRow
} from '../db/matchStats.js';
import { generateInningsSummary } from '../ai/inningsSummary.js';

export const matchesRouter = Router();

function buildMatchSummary(match: MatchRow, balls: ReturnType<typeof mapBallRow>[]) {
  const inn1 = computeInningsScorecard(
    1,
    balls,
    match.team_a,
    match.team_b,
    match.batting_order.innings1,
    match.overs_limit
  );
  const inn2 =
    match.current_innings === 2 || balls.some((b) => b.innings === 2)
      ? computeInningsScorecard(
          2,
          balls,
          match.team_b,
          match.team_a,
          match.batting_order.innings2,
          match.overs_limit
        )
      : null;

  return {
    id: match.id,
    slug: match.slug,
    title: match.title,
    format: match.format,
    oversLimit: match.overs_limit,
    teamA: match.team_a,
    teamB: match.team_b,
    teamAShort: match.team_a_short,
    teamBShort: match.team_b_short,
    status: match.status,
    currentInnings: match.current_innings,
    nextSeq: match.next_seq,
    isDemo: match.is_demo,
    simulatorPaused: match.simulator_paused,
    innings1: inn1,
    innings2: inn2
  };
}

matchesRouter.get('/', async (_req, res) => {
  try {
    const { rows: matchRows } = await pool.query(
      `SELECT * FROM matches ORDER BY is_demo DESC, created_at ASC`
    );
    const { rows: ballRows } = await pool.query(`SELECT * FROM balls ORDER BY seq ASC`);
    const ballsByMatch = new Map<string, ReturnType<typeof mapBallRow>[]>();
    for (const r of ballRows) {
      const b = mapBallRow(r);
      const list = ballsByMatch.get(b.matchId) || [];
      list.push(b);
      ballsByMatch.set(b.matchId, list);
    }

    const matches = (matchRows as MatchRow[]).map((m) =>
      buildMatchSummary(m, ballsByMatch.get(m.id) || [])
    );
    res.json({ matches });
  } catch (err) {
    console.error('List matches error:', err);
    res.status(500).json({ error: 'Failed to load matches' });
  }
});

matchesRouter.get('/:id', async (req, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const { rows: ballRows } = await pool.query(
      `SELECT * FROM balls WHERE match_id = $1 ORDER BY seq ASC`,
      [match.id]
    );
    const balls = ballRows.map(mapBallRow);

    const { rows: summaryRows } = await pool.query(
      `SELECT innings, highlights, source, generated_at FROM innings_summaries WHERE match_id = $1 ORDER BY innings ASC`,
      [match.id]
    );

    res.json({
      match: buildMatchSummary(match, balls),
      balls,
      inningsSummaries: summaryRows.map((s) => ({
        innings: Number(s.innings),
        highlights: s.highlights as string[],
        source: String(s.source),
        generatedAt: s.generated_at
      }))
    });
  } catch (err) {
    console.error('Get match error:', err);
    res.status(500).json({ error: 'Failed to load match' });
  }
});

matchesRouter.get('/:id/balls', async (req, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const rawSince = req.query.since;
    const since =
      typeof rawSince === 'string' && rawSince.trim() !== '' && !Number.isNaN(Number(rawSince))
        ? Math.max(0, Math.floor(Number(rawSince)))
        : 0;

    const { rows } = await pool.query(
      `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`,
      [match.id, since]
    );

    res.json({
      balls: rows.map(mapBallRow)
    });
  } catch (err) {
    console.error('Get balls error:', err);
    res.status(500).json({ error: 'Failed to load balls' });
  }
});

matchesRouter.get('/:id/summary', async (req, res) => {
  try {
    const match = await resolveMatch(pool, String(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const requestedInnings =
      req.query.innings === '2' ? 2 : req.query.innings === '1' ? 1 : match.current_innings;

    const { rows: existing } = await pool.query(
      `SELECT innings, highlights, source, generated_at FROM innings_summaries WHERE match_id = $1 AND innings = $2`,
      [match.id, requestedInnings]
    );
    if (existing.length > 0) {
      res.json({
        innings: Number(existing[0].innings),
        highlights: existing[0].highlights,
        source: existing[0].source,
        generatedAt: existing[0].generated_at
      });
      return;
    }

    const { rows: ballRows } = await pool.query(
      `SELECT * FROM balls WHERE match_id = $1 ORDER BY seq ASC`,
      [match.id]
    );
    const balls = ballRows.map(mapBallRow);
    const scorecard = computeInningsScorecard(
      requestedInnings,
      balls,
      requestedInnings === 1 ? match.team_a : match.team_b,
      requestedInnings === 1 ? match.team_b : match.team_a,
      requestedInnings === 1 ? match.batting_order.innings1 : match.batting_order.innings2,
      match.overs_limit
    );
    const summary = await generateInningsSummary(scorecard);

    // Persist if innings is completed
    if (scorecard.completed) {
      await pool.query(
        `INSERT INTO innings_summaries (match_id, innings, highlights, source)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (match_id, innings)
         DO UPDATE SET highlights = EXCLUDED.highlights, source = EXCLUDED.source, generated_at = NOW()`,
        [match.id, requestedInnings, JSON.stringify(summary.highlights), summary.source]
      );
    }

    res.json({
      innings: requestedInnings,
      highlights: summary.highlights,
      source: summary.source,
      completed: scorecard.completed
    });
  } catch (err) {
    console.error('Get summary error:', err);
    res.status(500).json({ error: 'Failed to generate innings summary' });
  }
});
