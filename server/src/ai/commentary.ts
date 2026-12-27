import type { BallRecord } from '../db/matchStats.js';
import { callGemini, isGeminiConfigured } from './gemini.js';

export function buildFallbackCommentary(ball: BallRecord): string {
  const prefix = `${ball.displayOver}:`;
  if (ball.isWicket) {
    return `${prefix} OUT! ${ball.bowler} dismisses ${ball.dismissedBatter || ball.striker} (${ball.wicketType || 'out'}). Score ${ball.scoreRuns}/${ball.scoreWickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `${prefix} Wide ball by ${ball.bowler}, ${ball.totalRuns} extra run(s) added.`;
  }
  if (ball.extraType === 'noball') {
    return `${prefix} No ball from ${ball.bowler}! ${ball.runs > 0 ? `${ball.striker} scores ${ball.runs}.` : 'Free hit coming up.'}`;
  }
  if (ball.extraType === 'legbye') {
    return `${prefix} Leg bye off ${ball.bowler}, ${ball.totalRuns} extra run${ball.totalRuns > 1 ? 's' : ''} taken.`;
  }
  if (ball.extraType === 'bye') {
    return `${prefix} Bye taken off ${ball.bowler}, ${ball.totalRuns} extra run${ball.totalRuns > 1 ? 's' : ''} added.`;
  }
  if (ball.runs === 6) {
    return `${prefix} SIX! ${ball.striker} clears the rope cleanly off ${ball.bowler}!`;
  }
  if (ball.runs === 4) {
    return `${prefix} FOUR! ${ball.striker} crunches ${ball.bowler} to the boundary.`;
  }
  if (ball.runs === 0) {
    return `${prefix} Dot ball from ${ball.bowler} to ${ball.striker}.`;
  }
  return `${prefix} ${ball.striker} rotates strike off ${ball.bowler} for ${ball.runs} run${ball.runs > 1 ? 's' : ''}.`;
}

export async function generateBallCommentary(ball: BallRecord): Promise<string> {
  if (!isGeminiConfigured()) {
    return buildFallbackCommentary(ball);
  }

  const ballData = {
    overNumber: ball.overNumber,
    ballInOver: ball.ballInOver,
    displayOver: ball.displayOver,
    bowler: ball.bowler,
    striker: ball.striker,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    score: `${ball.scoreRuns}/${ball.scoreWickets}`
  };

  const prompt = `Write ONE crisp broadcast commentary line (max 20 words) using ONLY the fields in this ball JSON. If mentioning the over number, use overNumber (e.g. "Over ${ball.overNumber}"), NOT the prefix of displayOver. Do NOT mention any player, shot history, or score not explicitly in this JSON.\n\nBALL_JSON:\n${JSON.stringify(ballData)}`;

  const aiLine = await callGemini(prompt, {
    systemInstruction:
      'You are a factual cricket commentator. Output strictly 1 single line of commentary grounded only in BALL_JSON.',
    maxOutputTokens: 70,
    timeoutMs: 9000
  });

  if (!aiLine) {
    return buildFallbackCommentary(ball);
  }
  const singleLine = aiLine.replace(/\s+/g, ' ').trim();
  return singleLine || buildFallbackCommentary(ball);
}
