import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import {
  classifyBucket,
  computeInningsScorecard,
  formatBallLabel,
  mapBallRow,
  scorePrediction,
  type BallRecord,
  type ExtraType,
  type MatchRow,
  type PredictionBucket
} from '../db/matchStats.js';
import { buildFallbackCommentary, generateBallCommentary } from '../ai/commentary.js';
import { generateInningsSummary } from '../ai/inningsSummary.js';
import { isGeminiCircuitOpen, isGeminiConfigured } from '../ai/gemini.js';
import { wsHub } from '../ws/hub.js';
import { sendWicketPushNotifications } from '../push/webPush.js';

const lastAiCommentaryAtMs = new Map<string, number>();

export interface ForcedBallOutcome {
  runs?: number;
  extras?: number;
  extraType?: ExtraType;
  isWicket?: boolean;
  wicketType?: string;
}

// Realistic T20 outcome distribution (~8.5 RPO, ~4.7% wicket probability => ~170/6 in 20 overs)
const OUTCOME_POOL: ForcedBallOutcome[] = [
  ...Array.from({ length: 12 }, () => ({ runs: 0 })),
  ...Array.from({ length: 14 }, () => ({ runs: 1 })),
  ...Array.from({ length: 6 }, () => ({ runs: 2 })),
  ...Array.from({ length: 4 }, () => ({ runs: 4 })),
  ...Array.from({ length: 2 }, () => ({ runs: 6 })),
  { runs: 0, extras: 1, extraType: 'wide' },
  { runs: 1, extras: 1, extraType: 'noball' },
  { runs: 0, extras: 1, extraType: 'legbye' },
  { runs: 0, isWicket: true, wicketType: 'caught' },
  { runs: 0, isWicket: true, wicketType: 'bowled' }
];

function pickRandomOutcome(): ForcedBallOutcome {
  const idx = Math.floor(Math.random() * OUTCOME_POOL.length);
  return OUTCOME_POOL[idx];
}

const matchLocks = new Map<string, Promise<unknown>>();

async function withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
  const prev = matchLocks.get(matchId) || Promise.resolve();
  const next = prev.then(fn, fn);
  matchLocks.set(matchId, next);
  try {
    return await next;
  } finally {
    if (matchLocks.get(matchId) === next) {
      matchLocks.delete(matchId);
    }
  }
}

export async function simulateNextBall(
  matchIdOrSlug: string,
  forced?: ForcedBallOutcome
): Promise<{ ball: BallRecord; resetOccurred?: boolean }> {
  return withMatchLock(matchIdOrSlug, async () => {
    const outcomeResult = await withTransaction(async (client) => {
      const { rows: matchRows } = await client.query(
        `SELECT * FROM matches WHERE id = $1 OR slug = $1 FOR UPDATE`,
        [matchIdOrSlug]
      );
      if (matchRows.length === 0) {
        throw new Error('MATCH_NOT_FOUND');
      }
      const match = matchRows[0] as MatchRow;

      let resetOccurred = false;
      // If match already completed and it's a demo match (or simulator invoked), loop cleanly!
      // IMPORTANT: Never reset next_seq so WS clients always observe strictly increasing integer seq.
      if (match.status === 'completed') {
        await client.query(`DELETE FROM balls WHERE match_id = $1`, [match.id]);
        await client.query(`DELETE FROM innings_summaries WHERE match_id = $1`, [match.id]);
        await client.query(`DELETE FROM predictions WHERE match_id = $1`, [match.id]);
        await client.query(
          `UPDATE matches SET status = 'live', current_innings = 1, updated_at = NOW() WHERE id = $1`,
          [match.id]
        );
        match.status = 'live';
        match.current_innings = 1;
        resetOccurred = true;
      }

      const innings = match.current_innings;
      const { rows: ballRows } = await client.query(
        `SELECT * FROM balls WHERE match_id = $1 ORDER BY seq ASC`,
        [match.id]
      );
      const allBalls = ballRows.map(mapBallRow);
      const inn1Balls = allBalls.filter((b) => b.innings === 1);
      const innBalls = allBalls.filter((b) => b.innings === innings);

      const battingOrder =
        innings === 1 ? match.batting_order.innings1 : match.batting_order.innings2;
      const bowlingOrder =
        innings === 1 ? match.bowling_order.innings1 : match.bowling_order.innings2;

      const prevLegalBalls = innBalls.filter((b) => b.isLegal).length;
      const prevRuns = innBalls.reduce((sum, b) => sum + b.totalRuns, 0);
      const prevWickets = innBalls.filter((b) => b.isWicket).length;

      // Determine striker, nonStriker, and next batter index
      let striker = battingOrder[0];
      let nonStriker = battingOrder[1];
      if (innBalls.length > 0) {
        const last = innBalls[innBalls.length - 1];
        const dismissedSet = new Set(
          innBalls.filter((b) => b.isWicket && b.dismissedBatter).map((b) => b.dismissedBatter!)
        );
        const usedBatters = new Set<string>();
        for (const b of innBalls) {
          usedBatters.add(b.striker);
          usedBatters.add(b.nonStriker);
        }
        const nextBat = battingOrder.find((name) => !usedBatters.has(name) && !dismissedSet.has(name));

        let curS = last.striker;
        let curNS = last.nonStriker;
        if (last.isWicket && last.dismissedBatter) {
          if (curS === last.dismissedBatter && nextBat) curS = nextBat;
          else if (curNS === last.dismissedBatter && nextBat) curNS = nextBat;
        } else if (last.runs % 2 === 1) {
          [curS, curNS] = [curNS, curS];
        }
        if (last.isLegal && last.legalBallsInInnings % 6 === 0) {
          [curS, curNS] = [curNS, curS];
        }
        striker = curS;
        nonStriker = curNS;
      }

      const overNumber = Math.floor(prevLegalBalls / 6) + 1;
      const bowler = bowlingOrder[(overNumber - 1) % bowlingOrder.length];

      const chosen = forced ?? pickRandomOutcome();
      const extraType: ExtraType = chosen.extraType ?? 'none';
      const isLegal = extraType !== 'wide' && extraType !== 'noball';
      const runs = chosen.runs ?? 0;
      const extras =
        chosen.extras ?? (extraType === 'wide' || extraType === 'noball' || extraType === 'bye' || extraType === 'legbye' ? 1 : 0);
      const totalRuns = runs + extras;
      const isWicket = Boolean(chosen.isWicket) && extraType !== 'wide';
      const wicketType = isWicket ? chosen.wicketType || 'caught' : null;
      const dismissedBatter = isWicket ? striker : null;

      const newLegalBalls = prevLegalBalls + (isLegal ? 1 : 0);
      const ballInOver = isLegal ? ((newLegalBalls - 1) % 6) + 1 : (prevLegalBalls % 6) + 1;
      const displayOver = formatBallLabel(newLegalBalls, isLegal);
      const scoreRuns = prevRuns + totalRuns;
      const scoreWickets = prevWickets + (isWicket ? 1 : 0);
      const seq = match.next_seq;

      const tempBall: BallRecord = {
        id: 0,
        matchId: match.id,
        seq,
        innings,
        overNumber,
        ballInOver,
        legalBallsInInnings: newLegalBalls,
        displayOver,
        runs,
        extras,
        extraType,
        totalRuns,
        isLegal,
        isWicket,
        wicketType,
        dismissedBatter,
        striker,
        nonStriker,
        bowler,
        scoreRuns,
        scoreWickets,
        commentary: null,
        createdAt: new Date().toISOString()
      };
      const initialCommentary = buildFallbackCommentary(tempBall);

      const { rows: insertedRows } = await client.query(
        `INSERT INTO balls (
          match_id, seq, innings, over_number, ball_in_over, legal_balls_in_innings,
          display_over, runs, extras, extra_type, total_runs, is_legal, is_wicket,
          wicket_type, dismissed_batter, striker, non_striker, bowler,
          score_runs, score_wickets, commentary
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
        RETURNING *`,
        [
          match.id,
          seq,
          innings,
          overNumber,
          ballInOver,
          newLegalBalls,
          displayOver,
          runs,
          extras,
          extraType,
          totalRuns,
          isLegal,
          isWicket,
          wicketType,
          dismissedBatter,
          striker,
          nonStriker,
          bowler,
          scoreRuns,
          scoreWickets,
          initialCommentary
        ]
      );
      const insertedBall = mapBallRow(insertedRows[0]);

      const inn1Runs = inn1Balls.reduce((sum, b) => sum + b.totalRuns, 0);
      const inningsEnded =
        scoreWickets >= 10 ||
        newLegalBalls >= match.overs_limit * 6 ||
        (innings === 2 && scoreRuns > inn1Runs);

      const overCompleted = (isLegal && newLegalBalls % 6 === 0) || inningsEnded;

      let scoredOverInfo: {
        innings: number;
        overNumber: number;
        actualRuns: number;
        actualBucket: PredictionBucket;
      } | null = null;

      if (overCompleted) {
        const { rows: overBalls } = await client.query(
          `SELECT COALESCE(SUM(total_runs), 0)::int AS over_runs FROM balls
           WHERE match_id = $1 AND innings = $2 AND over_number = $3`,
          [match.id, innings, overNumber]
        );
        const actualRuns = Number(overBalls[0].over_runs);
        const actualBucket = classifyBucket(actualRuns);

        const { rows: pendingPreds } = await client.query(
          `SELECT id, bucket FROM predictions
           WHERE match_id = $1 AND innings = $2 AND over_number = $3 AND points IS NULL`,
          [match.id, innings, overNumber]
        );
        for (const p of pendingPreds) {
          const pts = scorePrediction(p.bucket as PredictionBucket, actualBucket);
          await client.query(
            `UPDATE predictions SET actual_runs = $1, actual_bucket = $2, points = $3, scored_at = NOW()
             WHERE id = $4`,
            [actualRuns, actualBucket, pts, p.id]
          );
        }
        scoredOverInfo = { innings, overNumber, actualRuns, actualBucket };
      }

      let nextInnings: 1 | 2 = innings;
      let nextStatus: MatchRow['status'] = match.status;
      if (inningsEnded) {
        if (innings === 1) {
          nextInnings = 2;
        } else {
          nextStatus = 'completed';
        }
      }

      await client.query(
        `UPDATE matches SET next_seq = $1, current_innings = $2, status = $3, updated_at = NOW() WHERE id = $4`,
        [seq + 1, nextInnings, nextStatus, match.id]
      );

      const updatedBalls = [...allBalls, insertedBall];
      const completedScorecard = inningsEnded
        ? computeInningsScorecard(
            innings,
            updatedBalls,
            innings === 1 ? match.team_a : match.team_b,
            innings === 1 ? match.team_b : match.team_a,
            battingOrder,
            match.overs_limit
          )
        : null;

      return {
        match,
        ball: insertedBall,
        resetOccurred,
        scoredOverInfo,
        completedScorecard
      };
    });

    const { match, ball, resetOccurred, scoredOverInfo, completedScorecard } = outcomeResult;

    if (resetOccurred) {
      await wsHub.broadcast({ type: 'match_reset', matchId: match.id });
    }

    // Immediate non-blocking ball broadcast (< 100ms)
    await wsHub.broadcast({
      type: 'ball',
      seq: ball.seq,
      matchId: match.id,
      ball
    });

    // Fire-and-forget background Web Push (VAPID) notifications on wickets
    if (ball.isWicket) {
      void sendWicketPushNotifications(match.id, {
        title: `WICKET! ${match.team_a_short} vs ${match.team_b_short}`,
        body: `${ball.dismissedBatter || ball.striker} out (${ball.wicketType || 'out'}) at ${ball.displayOver} — ${ball.scoreRuns}/${ball.scoreWickets}`,
        matchId: match.id,
        seq: ball.seq,
        url: `/?tab=live`
      }).catch(() => undefined);
    }

    if (scoredOverInfo) {
      await wsHub.broadcast({
        type: 'prediction_scored',
        matchId: match.id,
        ...scoredOverInfo
      });
    }

    // Fire-and-forget Gemini commentary enrichment (never blocks simulator or WS delivery).
    // Skip whenever ENABLE_SIMULATOR_AI=false or there are 0 connected WS clients for this match
    // so an idling demo loop never burns Gemini quota (deterministic commentary stays intact).
    const isHighlightBall = ball.isWicket || ball.runs === 4 || ball.runs === 6;
    const prevAiTs = lastAiCommentaryAtMs.get(match.id) ?? 0;
    const hasViewers = wsHub.getClientCount(match.id) > 0;
    const shouldEnrichCommentary =
      config.enableSimulatorAi &&
      hasViewers &&
      isGeminiConfigured() &&
      !isGeminiCircuitOpen() &&
      (isHighlightBall || Date.now() - prevAiTs >= 30_000);

    if (shouldEnrichCommentary) {
      lastAiCommentaryAtMs.set(match.id, Date.now());
      void (async () => {
        try {
          const aiLine = await generateBallCommentary(ball);
          if (aiLine && aiLine !== ball.commentary) {
            await pool.query(`UPDATE balls SET commentary = $1 WHERE id = $2`, [aiLine, ball.id]);
            await wsHub.broadcast({
              type: 'commentary',
              matchId: match.id,
              seq: ball.seq,
              commentary: aiLine
            });
          }
        } catch {
          // Non-blocking: ignore enrichment failure
        }
      })();
    }

    // Fire-and-forget AI innings summary (G2) when an innings finishes
    if (completedScorecard) {
      void (async () => {
        try {
          const summary = await generateInningsSummary(completedScorecard);
          await pool.query(
            `INSERT INTO innings_summaries (match_id, innings, highlights, source)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (match_id, innings)
             DO UPDATE SET highlights = EXCLUDED.highlights, source = EXCLUDED.source, generated_at = NOW()`,
            [
              match.id,
              completedScorecard.innings,
              JSON.stringify(summary.highlights),
              summary.source
            ]
          );
          await wsHub.broadcast({
            type: 'innings_summary',
            matchId: match.id,
            innings: completedScorecard.innings,
            highlights: summary.highlights
          });
        } catch {
          // Non-blocking
        }
      })();
    }

    return { ball, resetOccurred };
  });
}

let simTimer: NodeJS.Timeout | null = null;

export function startDemoSimulator(): void {
  if (!config.enableSimulator || simTimer) return;
  const intervalMs = Math.max(1000, Math.min(config.simulatorIntervalMs, 2900));
  simTimer = setInterval(async () => {
    try {
      const { rows } = await pool.query(
        `SELECT id, simulator_paused FROM matches WHERE is_demo = TRUE LIMIT 1`
      );
      if (rows.length > 0 && !rows[0].simulator_paused) {
        await simulateNextBall(rows[0].id);
      }
    } catch (err) {
      console.error('Demo simulator tick error:', err);
    }
  }, intervalMs);
}

export function stopDemoSimulator(): void {
  if (simTimer) {
    clearInterval(simTimer);
    simTimer = null;
  }
}
