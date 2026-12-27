import type pg from 'pg';

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface BallRecord {
  id: number;
  matchId: string;
  seq: number;
  innings: 1 | 2;
  overNumber: number;
  ballInOver: number;
  legalBallsInInnings: number;
  displayOver: string;
  runs: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  striker: string;
  nonStriker: string;
  bowler: string;
  scoreRuns: number;
  scoreWickets: number;
  commentary: string | null;
  createdAt: string;
}

export interface MatchRow {
  id: string;
  slug: string;
  title: string;
  format: string;
  overs_limit: number;
  team_a: string;
  team_b: string;
  team_a_short: string;
  team_b_short: string;
  batting_order: { innings1: string[]; innings2: string[] };
  bowling_order: { innings1: string[]; innings2: string[] };
  status: 'upcoming' | 'live' | 'completed';
  current_innings: 1 | 2;
  next_seq: number;
  is_demo: boolean;
  simulator_paused: boolean;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  onCrease: boolean;
  isStriker: boolean;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverSummary {
  overNumber: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  balls: BallRecord[];
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  extras: {
    total: number;
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  batters: BatterStats[];
  bowlers: BowlerStats[];
  oversList: OverSummary[];
  currentStriker: BatterStats | null;
  currentNonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  completed: boolean;
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completedOvers}.${rem}`;
}

export function formatBallLabel(legalBalls: number, isLegal: boolean): string {
  if (!isLegal) {
    return formatOvers(legalBalls);
  }
  if (legalBalls <= 0) return '0.0';
  const overIdx = Math.floor((legalBalls - 1) / 6);
  const ballIdx = ((legalBalls - 1) % 6) + 1;
  return `${overIdx}.${ballIdx}`;
}

export function computeRunRate(totalRuns: number, legalBalls: number): string {
  if (legalBalls <= 0) return '0.00';
  return ((totalRuns * 6) / legalBalls).toFixed(2);
}

export function classifyBucket(overRuns: number): PredictionBucket {
  if (overRuns <= 5) return '0-5';
  if (overRuns <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: PredictionBucket, actual: PredictionBucket): number {
  if (predicted === actual) return 10;
  const order: Record<PredictionBucket, number> = { '0-5': 0, '6-10': 1, '11+': 2 };
  if (Math.abs(order[predicted] - order[actual]) === 1) return 3;
  return 0;
}

export function mapBallRow(row: Record<string, unknown>): BallRecord {
  return {
    id: Number(row.id),
    matchId: String(row.match_id),
    seq: Number(row.seq),
    innings: Number(row.innings) as 1 | 2,
    overNumber: Number(row.over_number),
    ballInOver: Number(row.ball_in_over),
    legalBallsInInnings: Number(row.legal_balls_in_innings),
    displayOver: String(row.display_over),
    runs: Number(row.runs),
    extras: Number(row.extras),
    extraType: String(row.extra_type) as ExtraType,
    totalRuns: Number(row.total_runs),
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type ? String(row.wicket_type) : null,
    dismissedBatter: row.dismissed_batter ? String(row.dismissed_batter) : null,
    striker: String(row.striker),
    nonStriker: String(row.non_striker),
    bowler: String(row.bowler),
    scoreRuns: Number(row.score_runs),
    scoreWickets: Number(row.score_wickets),
    commentary: row.commentary ? String(row.commentary) : null,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
  };
}

export async function resolveMatch(
  db: pg.Pool | pg.PoolClient,
  idOrSlug: string
): Promise<MatchRow | null> {
  const { rows } = await db.query(
    `SELECT * FROM matches WHERE id = $1 OR slug = $1 LIMIT 1`,
    [idOrSlug]
  );
  if (rows.length === 0) return null;
  return rows[0] as MatchRow;
}

export function computeInningsScorecard(
  innings: 1 | 2,
  balls: BallRecord[],
  battingTeam: string,
  bowlingTeam: string,
  lineup: string[],
  oversLimit: number
): InningsScorecard {
  const innBalls = balls.filter((b) => b.innings === innings);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<number, OverSummary>();

  const ensureBatter = (name: string): BatterStats => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        onCrease: false,
        isStriker: false
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        economy: 0
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  for (const ball of innBalls) {
    runs += ball.totalRuns;
    if (ball.isLegal) legalBalls += 1;
    if (ball.isWicket) wickets += 1;

    extras.total += ball.extras;
    if (ball.extraType === 'wide') extras.wides += ball.extras;
    if (ball.extraType === 'noball') extras.noballs += ball.extras;
    if (ball.extraType === 'bye') extras.byes += ball.extras;
    if (ball.extraType === 'legbye') extras.legbyes += ball.extras;

    const striker = ensureBatter(ball.striker);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      striker.balls += 1;
    }
    striker.runs += ball.runs;
    if (ball.runs === 4) striker.fours += 1;
    if (ball.runs === 6) striker.sixes += 1;

    if (ball.isWicket && ball.dismissedBatter) {
      const dismissed = ensureBatter(ball.dismissedBatter);
      dismissed.isOut = true;
      dismissed.dismissal = ball.wicketType || 'out';
    }

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) bowler.legalBalls += 1;
    // Byes and leg-byes are not charged to bowler
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      bowler.runsConceded += ball.totalRuns;
    }
    if (ball.isWicket && ball.wicketType !== 'run out') {
      bowler.wickets += 1;
    }

    let overSummary = overMap.get(ball.overNumber);
    if (!overSummary) {
      overSummary = {
        overNumber: ball.overNumber,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        balls: []
      };
      overMap.set(ball.overNumber, overSummary);
    }
    overSummary.runs += ball.totalRuns;
    if (ball.isWicket) overSummary.wickets += 1;
    if (ball.isLegal) overSummary.legalBalls += 1;
    overSummary.balls.push(ball);
    if (overSummary.legalBalls >= 6) overSummary.completed = true;
  }

  // Maidens calculation
  for (const ov of overMap.values()) {
    if (ov.completed && ov.runs === 0) {
      const bName = ov.balls[0]?.bowler;
      if (bName && bowlerMap.has(bName)) {
        bowlerMap.get(bName)!.maidens += 1;
      }
    }
  }

  for (const b of batterMap.values()) {
    b.strikeRate = b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(2)) : 0;
  }
  for (const bw of bowlerMap.values()) {
    bw.overs = formatOvers(bw.legalBalls);
    bw.economy = bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0;
  }

  const lastBall = innBalls[innBalls.length - 1];
  let currentStriker: BatterStats | null = null;
  let currentNonStriker: BatterStats | null = null;
  let currentBowler: BowlerStats | null = null;

  if (lastBall) {
    currentBowler = bowlerMap.get(lastBall.bowler) || null;
    // Determine active crease batters from not-out batters in order of appearance, or lastBall
    const active = Array.from(batterMap.values()).filter((b) => !b.isOut);
    if (active.length >= 2) {
      const s = batterMap.get(lastBall.striker);
      const ns = batterMap.get(lastBall.nonStriker);
      if (s && !s.isOut) {
        s.onCrease = true;
        s.isStriker = true;
        currentStriker = s;
      }
      if (ns && !ns.isOut) {
        ns.onCrease = true;
        currentNonStriker = ns;
      }
      if (!currentStriker) {
        currentStriker = active[0];
        currentStriker.onCrease = true;
        currentStriker.isStriker = true;
      }
      if (!currentNonStriker) {
        const other = active.find((a) => a.name !== currentStriker!.name);
        if (other) {
          other.onCrease = true;
          currentNonStriker = other;
        }
      }
    } else if (active.length === 1) {
      active[0].onCrease = true;
      active[0].isStriker = true;
      currentStriker = active[0];
    }
  } else if (lineup.length >= 2) {
    currentStriker = ensureBatter(lineup[0]);
    currentStriker.onCrease = true;
    currentStriker.isStriker = true;
    currentNonStriker = ensureBatter(lineup[1]);
    currentNonStriker.onCrease = true;
  }

  const completed = wickets >= 10 || legalBalls >= oversLimit * 6;

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    extras,
    batters: Array.from(batterMap.values()),
    bowlers: Array.from(bowlerMap.values()),
    oversList: Array.from(overMap.values()).sort((a, b) => a.overNumber - b.overNumber),
    currentStriker,
    currentNonStriker,
    currentBowler,
    completed
  };
}
