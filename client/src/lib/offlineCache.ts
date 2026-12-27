import type { BallRecord, InningsSummaryData, MatchSummary } from '../types';

const SNAPSHOT_KEY = 'krikbuzz_offline_snapshot_v1';

export interface OfflineMatchSnapshot {
  match: MatchSummary;
  balls: BallRecord[];
  inningsSummaries: InningsSummaryData[];
  savedAt: string;
}

export function saveOfflineSnapshot(
  matchId: string,
  snapshot: Omit<OfflineMatchSnapshot, 'savedAt'>
): void {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    const map: Record<string, OfflineMatchSnapshot> = raw ? JSON.parse(raw) : {};
    map[matchId] = {
      ...snapshot,
      balls: snapshot.balls.slice(-180),
      savedAt: new Date().toISOString()
    };
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadOfflineSnapshot(matchId: string): OfflineMatchSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const map: Record<string, OfflineMatchSnapshot> = JSON.parse(raw);
    return map[matchId] || null;
  } catch {
    return null;
  }
}

export function loadAllOfflineMatches(): MatchSummary[] {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return [];
    const map: Record<string, OfflineMatchSnapshot> = JSON.parse(raw);
    return Object.values(map).map((s) => s.match);
  } catch {
    return [];
  }
}
