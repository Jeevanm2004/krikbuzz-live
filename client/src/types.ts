export type UserRole = 'fan' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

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

export interface MatchSummary {
  id: string;
  slug: string;
  title: string;
  format: string;
  oversLimit: number;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  status: 'upcoming' | 'live' | 'completed';
  currentInnings: 1 | 2;
  nextSeq: number;
  isDemo: boolean;
  simulatorPaused: boolean;
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
}

export interface InningsSummaryData {
  innings: number;
  highlights: [string, string, string];
  source: string;
  generatedAt?: string;
}

export interface PredictionRecord {
  id: number;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  scoredAt?: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictionsCount: number;
  exactHits: number;
  adjacentHits: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  userRole: string;
  text: string;
  createdAt: string;
}

export interface QaEntry {
  id: string;
  question: string;
  answer: string;
  grounded: boolean;
}

export type ActiveTab = 'live' | 'predict' | 'chat' | 'ask';
export type ConnectionState = 'live' | 'reconnecting' | 'offline';
