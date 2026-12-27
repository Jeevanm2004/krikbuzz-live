import type {
  AuthUser,
  BallRecord,
  ChatMessage,
  InningsSummaryData,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionRecord
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function getToken(): string | null {
  try {
    return localStorage.getItem('krikbuzz_token');
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // non-json response
  }

  if (!res.ok) {
    const errMsg =
      typeof json.error === 'string' ? json.error : `Request failed (${res.status})`;
    throw new ApiError(res.status, errMsg);
  }
  return json as unknown as T;
}

export const api = {
  signup(body: { email: string; password: string; name: string }) {
    return request<{ token: string; user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },
  login(body: { email: string; password: string }) {
    return request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },
  me() {
    return request<{ user: AuthUser }>('/api/auth/me');
  },
  listMatches() {
    return request<{ matches: MatchSummary[] }>('/api/matches');
  },
  getMatch(matchId: string) {
    return request<{
      match: MatchSummary;
      balls: BallRecord[];
      inningsSummaries: InningsSummaryData[];
    }>(`/api/matches/${encodeURIComponent(matchId)}`);
  },
  getBallsSince(matchId: string, since: number) {
    return request<{ balls: BallRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    );
  },
  getInningsSummary(matchId: string, innings: number) {
    return request<InningsSummaryData>(
      `/api/matches/${encodeURIComponent(matchId)}/summary?innings=${innings}`
    );
  },
  getPredictions(matchId: string) {
    return request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`
    );
  },
  submitPrediction(matchId: string, body: { innings: number; over: number; bucket: PredictionBucket }) {
    return request<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(body)
      }
    );
  },
  getLeaderboard(matchId: string) {
    return request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    );
  },
  getChat(matchId: string) {
    return request<{ messages: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`
    );
  },
  sendChat(matchId: string, text: string) {
    return request<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text })
      }
    );
  },
  askMatch(matchId: string, question: string) {
    return request<{ answer: string; grounded: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question })
      }
    );
  },
  simulate(matchId: string, action: 'ball' | 'over' | 'reset' | 'pause' | 'resume' = 'ball') {
    return request<{ status: string; action?: string; simulatorPaused?: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify({ action })
      }
    );
  },
  getVapidPublicKey() {
    return request<{ enabled: boolean; publicKey: string | null }>('/api/push/vapid-public-key');
  },
  subscribePush(matchId: string, subscription: PushSubscriptionJSON) {
    return request<{ subscribed: boolean; matchId: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/push/subscribe`,
      {
        method: 'POST',
        body: JSON.stringify(subscription)
      }
    );
  },
  unsubscribePush(matchId: string, endpoint: string) {
    return request<{ subscribed: boolean; matchId: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/push/unsubscribe`,
      {
        method: 'POST',
        body: JSON.stringify({ endpoint })
      }
    );
  }
};
