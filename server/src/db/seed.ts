import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { hashPassword } from '../auth/crypto.js';
import { computeInningsScorecard, formatBallLabel, type BallRecord, type ExtraType } from './matchStats.js';

const IND_BATTING = [
  'R. Sharma',
  'S. Gill',
  'V. Kohli',
  'S. Yadav',
  'R. Pant',
  'H. Pandya',
  'R. Jadeja',
  'A. Patel',
  'J. Bumrah',
  'M. Siraj',
  'A. Singh'
];

const AUS_BOWLING = ['M. Starc', 'J. Hazlewood', 'P. Cummins', 'A. Zampa', 'G. Maxwell'];

const AUS_BATTING = [
  'T. Head',
  'M. Marsh',
  'S. Smith',
  'G. Maxwell',
  'M. Stoinis',
  'T. David',
  'J. Inglis',
  'P. Cummins',
  'M. Starc',
  'A. Zampa',
  'J. Hazlewood'
];

const IND_BOWLING = ['J. Bumrah', 'A. Singh', 'M. Siraj', 'H. Pandya', 'A. Patel', 'R. Jadeja'];

const ENG_BATTING = [
  'P. Salt',
  'J. Buttler',
  'W. Jacks',
  'H. Brook',
  'L. Livingstone',
  'M. Ali',
  'S. Curran',
  'C. Jordan',
  'J. Archer',
  'A. Rashid',
  'M. Wood'
];

const SA_BOWLING = ['K. Rabada', 'A. Nortje', 'M. Jansen', 'K. Maharaj', 'T. Shamsi'];

const SA_BATTING = [
  'Q. de Kock',
  'R. Hendricks',
  'A. Markram',
  'H. Klaasen',
  'D. Miller',
  'T. Stubbs',
  'M. Jansen',
  'K. Maharaj',
  'K. Rabada',
  'A. Nortje',
  'T. Shamsi'
];

const ENG_BOWLING = ['J. Archer', 'M. Wood', 'S. Curran', 'C. Jordan', 'A. Rashid'];

interface SeedOutcome {
  runs: number;
  extras?: number;
  extraType?: ExtraType;
  isWicket?: boolean;
  wicketType?: string;
}

function buildDeterministicCommentary(
  displayOver: string,
  bowler: string,
  striker: string,
  outcome: SeedOutcome
): string {
  if (outcome.isWicket) {
    return `${displayOver}: WICKET! ${bowler} removes ${striker} (${outcome.wicketType || 'caught'})!`;
  }
  if (outcome.extraType === 'wide') {
    return `${displayOver}: ${bowler} sprays it down leg, wide called.`;
  }
  if (outcome.extraType === 'noball') {
    return `${displayOver}: No ball from ${bowler}! Free hit coming up.`;
  }
  if (outcome.runs === 6) {
    return `${displayOver}: MAXIMUM! ${striker} launches ${bowler} deep into the stands for 6!`;
  }
  if (outcome.runs === 4) {
    return `${displayOver}: FOUR! ${striker} threads the gap off ${bowler}.`;
  }
  if (outcome.runs === 0) {
    return `${displayOver}: Dot ball, ${bowler} keeps ${striker} quiet.`;
  }
  return `${displayOver}: ${striker} works ${bowler} for ${outcome.runs} run${outcome.runs > 1 ? 's' : ''}.`;
}

function generateSeedBallsForMatch(
  matchId: string,
  battingLineup: string[],
  bowlingLineup: string[],
  targetLegalBalls: number
): Omit<BallRecord, 'id' | 'createdAt'>[] {
  // Deterministic scripted pattern so demo match starts around 136/3 in 15.3 overs with Kohli ~64*
  const pattern: SeedOutcome[] = [
    { runs: 1 },
    { runs: 4 },
    { runs: 0 },
    { runs: 2 },
    { runs: 1 },
    { runs: 0 },
    { runs: 4 },
    { runs: 1 },
    { runs: 6 },
    { runs: 0 },
    { runs: 1 },
    { runs: 2 },
    { runs: 0, isWicket: true, wicketType: 'caught' },
    { runs: 1 },
    { runs: 4 },
    { runs: 1 },
    { runs: 0 },
    { runs: 2 },
    { runs: 0, extras: 1, extraType: 'wide' },
    { runs: 1 },
    { runs: 6 },
    { runs: 1 },
    { runs: 0 },
    { runs: 4 },
    { runs: 1 },
    { runs: 0 },
    { runs: 1 },
    { runs: 2 },
    { runs: 0, isWicket: true, wicketType: 'bowled' },
    { runs: 1 },
    { runs: 4 },
    { runs: 0 },
    { runs: 1 },
    { runs: 1 },
    { runs: 2 },
    { runs: 6 },
    { runs: 1 },
    { runs: 0 },
    { runs: 4 },
    { runs: 1 },
    { runs: 0 },
    { runs: 1 },
    { runs: 0, isWicket: true, wicketType: 'lbw' },
    { runs: 4 },
    { runs: 1 },
    { runs: 2 },
    { runs: 0 },
    { runs: 1 }
  ];

  const balls: Omit<BallRecord, 'id' | 'createdAt'>[] = [];
  let seq = 1;
  let legalBalls = 0;
  let scoreRuns = 0;
  let scoreWickets = 0;
  let nextBatterIdx = 2;
  let striker = battingLineup[0];
  let nonStriker = battingLineup[1];
  let idx = 0;

  while (legalBalls < targetLegalBalls && scoreWickets < 10) {
    const outcome = pattern[idx % pattern.length];
    idx += 1;
    // Keep wickets capped at 3 for clean initial state
    const safeOutcome: SeedOutcome =
      outcome.isWicket && scoreWickets >= 3 ? { runs: 1 } : outcome;

    const extraType: ExtraType = safeOutcome.extraType || 'none';
    const extras = safeOutcome.extras ?? 0;
    const isLegal = extraType !== 'wide' && extraType !== 'noball';
    const overNumber = Math.floor(legalBalls / 6) + 1;
    const ballInOver = (legalBalls % 6) + (isLegal ? 1 : 0) || 1;
    const bowler = bowlingLineup[(overNumber - 1) % bowlingLineup.length];

    if (isLegal) legalBalls += 1;
    const totalRuns = safeOutcome.runs + extras;
    scoreRuns += totalRuns;

    const displayOver = formatBallLabel(legalBalls, isLegal);
    let dismissedBatter: string | null = null;
    if (safeOutcome.isWicket) {
      scoreWickets += 1;
      dismissedBatter = striker;
    }

    balls.push({
      matchId,
      seq,
      innings: 1,
      overNumber,
      ballInOver,
      legalBallsInInnings: legalBalls,
      displayOver,
      runs: safeOutcome.runs,
      extras,
      extraType,
      totalRuns,
      isLegal,
      isWicket: Boolean(safeOutcome.isWicket),
      wicketType: safeOutcome.isWicket ? safeOutcome.wicketType || 'caught' : null,
      dismissedBatter,
      striker,
      nonStriker,
      bowler,
      scoreRuns,
      scoreWickets,
      commentary: buildDeterministicCommentary(displayOver, bowler, striker, safeOutcome)
    });
    seq += 1;

    if (safeOutcome.isWicket) {
      if (nextBatterIdx < battingLineup.length) {
        striker = battingLineup[nextBatterIdx++];
      }
    } else if (safeOutcome.runs % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (isLegal && legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  return balls;
}

export async function runSeed(): Promise<void> {
  // 1. Seed Demo Fan & Admin users
  const demoUsers = [
    {
      email: 'fan@krikbuzz.live',
      name: 'Demo Fan',
      password: 'fan12345',
      role: 'fan'
    },
    {
      email: 'admin@krikbuzz.live',
      name: 'Match Referee',
      password: 'admin12345',
      role: 'admin'
    }
  ];

  for (const u of demoUsers) {
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [u.email]);
    if (existing.rows.length === 0) {
      await pool.query(
        `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)`,
        [u.email, u.name, hashPassword(u.password), u.role]
      );
    }
  }

  // 2. Seed matches
  const matches = [
    {
      id: 'demo',
      slug: 'demo',
      title: 'Live: IND vs AUS — Demo Match',
      format: 'T20',
      overs_limit: 20,
      team_a: 'India',
      team_b: 'Australia',
      team_a_short: 'IND',
      team_b_short: 'AUS',
      batting_order: { innings1: IND_BATTING, innings2: AUS_BATTING },
      bowling_order: { innings1: AUS_BOWLING, innings2: IND_BOWLING },
      is_demo: true,
      seedBalls: 93 // 15.3 overs
    },
    {
      id: 'eng-vs-sa',
      slug: 'eng-vs-sa',
      title: 'ENG vs SA — Champions Clash',
      format: 'T20',
      overs_limit: 20,
      team_a: 'England',
      team_b: 'South Africa',
      team_a_short: 'ENG',
      team_b_short: 'SA',
      batting_order: { innings1: ENG_BATTING, innings2: SA_BATTING },
      bowling_order: { innings1: SA_BOWLING, innings2: ENG_BOWLING },
      is_demo: false,
      seedBalls: 36 // 6.0 overs
    }
  ];

  for (const m of matches) {
    const existing = await pool.query('SELECT id FROM matches WHERE id = $1', [m.id]);
    if (existing.rows.length === 0) {
      const seedBalls = generateSeedBallsForMatch(
        m.id,
        m.batting_order.innings1,
        m.bowling_order.innings1,
        m.seedBalls
      );
      await pool.query(
        `INSERT INTO matches (
          id, slug, title, format, overs_limit, team_a, team_b, team_a_short, team_b_short,
          batting_order, bowling_order, status, current_innings, next_seq, is_demo
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'live',1,$12,$13)`,
        [
          m.id,
          m.slug,
          m.title,
          m.format,
          m.overs_limit,
          m.team_a,
          m.team_b,
          m.team_a_short,
          m.team_b_short,
          JSON.stringify(m.batting_order),
          JSON.stringify(m.bowling_order),
          seedBalls.length + 1,
          m.is_demo
        ]
      );

      for (const b of seedBalls) {
        await pool.query(
          `INSERT INTO balls (
            match_id, seq, innings, over_number, ball_in_over, legal_balls_in_innings,
            display_over, runs, extras, extra_type, total_runs, is_legal, is_wicket,
            wicket_type, dismissed_batter, striker, non_striker, bowler,
            score_runs, score_wickets, commentary
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
          [
            b.matchId,
            b.seq,
            b.innings,
            b.overNumber,
            b.ballInOver,
            b.legalBallsInInnings,
            b.displayOver,
            b.runs,
            b.extras,
            b.extraType,
            b.totalRuns,
            b.isLegal,
            b.isWicket,
            b.wicketType,
            b.dismissedBatter,
            b.striker,
            b.nonStriker,
            b.bowler,
            b.scoreRuns,
            b.scoreWickets,
            b.commentary
          ]
        );
      }

      // Compute & verify initial innings summary placeholder if needed
      void computeInningsScorecard;
    }
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  runSeed()
    .then(() => {
      console.log('Seed completed successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
