import type { InningsScorecard } from '../db/matchStats.js';
import { callGemini, isGeminiConfigured } from './gemini.js';
import { verifyNumbersGrounded } from './askMatch.js';

export interface InningsSummaryResult {
  highlights: [string, string, string];
  source: 'gemini' | 'deterministic';
}

export function buildFallbackInningsSummary(scorecard: InningsScorecard): InningsSummaryResult {
  const topBatter = [...scorecard.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowler = [...scorecard.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.economy - b.economy
  )[0];

  const h1 = `${scorecard.battingTeam} posted ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs (CRR ${scorecard.runRate}).`;
  const h2 = topBatter
    ? `Top batter: ${topBatter.name} scored ${topBatter.runs}${topBatter.isOut ? '' : '*'} off ${topBatter.balls} balls (${topBatter.fours}x4, ${topBatter.sixes}x6, SR ${topBatter.strikeRate}).`
    : `Extras contributed ${scorecard.extras.total} runs to the innings total.`;
  const h3 = topBowler
    ? `Leading bowler: ${topBowler.name} returned ${topBowler.overs}-${topBowler.maidens}-${topBowler.runsConceded}-${topBowler.wickets} (Econ ${topBowler.economy}).`
    : `${scorecard.bowlingTeam} conceded ${scorecard.runs} runs across ${scorecard.overs} overs.`;

  return {
    highlights: [h1, h2, h3],
    source: 'deterministic'
  };
}

export async function generateInningsSummary(
  scorecard: InningsScorecard
): Promise<InningsSummaryResult> {
  if (!isGeminiConfigured()) {
    return buildFallbackInningsSummary(scorecard);
  }

  const compactStats = {
    innings: scorecard.innings,
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    extras: scorecard.extras.total,
    batters: scorecard.batters.slice(0, 6).map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      isOut: b.isOut
    })),
    bowlers: scorecard.bowlers.map((bw) => ({
      name: bw.name,
      overs: bw.overs,
      runsConceded: bw.runsConceded,
      wickets: bw.wickets,
      economy: bw.economy
    }))
  };

  const prompt = `Summarize this cricket innings into exactly 3 factual bullet highlights as a JSON array of 3 strings. Use ONLY numbers and player names present in INNINGS_DATA.\n\nINNINGS_DATA:\n${JSON.stringify(compactStats)}`;

  const raw = await callGemini(prompt, {
    systemInstruction:
      'Return ONLY a JSON array of exactly 3 concise strings grounded strictly in INNINGS_DATA. Never invent numbers.',
    responseMimeType: 'application/json',
    maxOutputTokens: 250,
    timeoutMs: 12000
  });

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (
        Array.isArray(parsed) &&
        parsed.length === 3 &&
        parsed.every((item) => typeof item === 'string' && item.trim().length > 0)
      ) {
        const highlights: [string, string, string] = [
          parsed[0].trim(),
          parsed[1].trim(),
          parsed[2].trim()
        ];
        if (!verifyNumbersGrounded(highlights.join(' '), compactStats)) {
          return buildFallbackInningsSummary(scorecard);
        }
        return {
          highlights,
          source: 'gemini'
        };
      }
    } catch {
      // fall through
    }
  }

  return buildFallbackInningsSummary(scorecard);
}
