import type { BallRecord, ChatMessage } from '../types';

export type WsIncomingEvent =
  | { type: 'ball'; seq: number; matchId: string; ball: BallRecord }
  | { type: 'commentary'; matchId: string; seq: number; commentary: string }
  | { type: 'chat'; matchId: string; message: ChatMessage }
  | {
      type: 'prediction_scored';
      matchId: string;
      innings: number;
      overNumber: number;
      actualRuns: number;
      actualBucket: string;
    }
  | {
      type: 'innings_summary';
      matchId: string;
      innings: number;
      highlights: [string, string, string];
    }
  | { type: 'match_reset'; matchId: string };

export interface MatchWsOptions {
  matchId: string;
  getLastSeq: () => number;
  onEvent: (event: WsIncomingEvent) => void;
  onStatusChange: (connected: boolean) => void;
}

export function createMatchWsClient(opts: MatchWsOptions) {
  let ws: WebSocket | null = null;
  let closedByUser = false;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = () => {
    if (closedByUser) return;
    if (!navigator.onLine) {
      opts.onStatusChange(false);
      reconnectTimer = window.setTimeout(connect, 2500);
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const since = opts.getLastSeq();
    const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
      opts.matchId
    )}&since=${since}`;

    ws = new WebSocket(url);

    ws.onopen = () => {
      attempt = 0;
      opts.onStatusChange(true);
    };

    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as WsIncomingEvent;
        opts.onEvent(parsed);
      } catch {
        // ignore invalid frames
      }
    };

    ws.onclose = () => {
      opts.onStatusChange(false);
      if (closedByUser) return;
      const delay = Math.min(1000 * Math.pow(1.5, attempt), 8000);
      attempt += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  const onOnline = () => {
    if (closedByUser) return;
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      attempt = 0;
      connect();
    }
  };
  window.addEventListener('online', onOnline);

  connect();

  return () => {
    closedByUser = true;
    window.removeEventListener('online', onOnline);
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    if (ws) {
      ws.close();
      ws = null;
    }
  };
}
