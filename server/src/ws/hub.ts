import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { createClient } from 'redis';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { mapBallRow, resolveMatch, type BallRecord } from '../db/matchStats.js';

export type WsEvent =
  | { type: 'ball'; seq: number; matchId: string; ball: BallRecord }
  | { type: 'commentary'; matchId: string; seq: number; commentary: string }
  | {
      type: 'chat';
      matchId: string;
      message: {
        id: number;
        matchId: string;
        userId: string;
        userName: string;
        userRole: string;
        text: string;
        createdAt: string;
      };
    }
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

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  ready: boolean;
  isAlive: boolean;
  lastSentSeq: number;
  pendingQueue: WsEvent[];
}

class MatchWsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientSession>();
  private redisPub: ReturnType<typeof createClient> | null = null;
  private redisSub: ReturnType<typeof createClient> | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private redisRetryTimer: NodeJS.Timeout | null = null;
  private closing = false;

  getRedisClient(): ReturnType<typeof createClient> | null {
    return this.redisPub?.isOpen ? this.redisPub : null;
  }

  getClientCount(matchId?: string): number {
    if (!matchId) return this.clients.size;
    let count = 0;
    for (const s of this.clients) {
      if (s.matchId === matchId) count += 1;
    }
    return count;
  }

  async initRedis(): Promise<void> {
    if (!config.redisUrl || this.closing || this.redisPub?.isOpen) return;
    try {
      const pub = createClient({ url: config.redisUrl });
      const sub = pub.duplicate();
      pub.on('error', (err) => console.error('Redis pub error:', err));
      sub.on('error', (err) => console.error('Redis sub error:', err));
      await Promise.all([pub.connect(), sub.connect()]);
      await sub.pSubscribe('krikbuzz:match:*', (message) => {
        try {
          const event = JSON.parse(message) as WsEvent;
          this.dispatchLocal(event, message);
        } catch {
          // ignore malformed pub/sub message
        }
      });
      this.redisPub = pub;
      this.redisSub = sub;
      if (this.redisRetryTimer) {
        clearTimeout(this.redisRetryTimer);
        this.redisRetryTimer = null;
      }
      console.log('Redis pub/sub connected for WebSocket scaling.');
    } catch (err) {
      console.warn('Redis unavailable, continuing with in-memory WS broadcast (will retry in 15s):', err);
      if (!this.closing && !this.redisRetryTimer) {
        this.redisRetryTimer = setTimeout(() => {
          this.redisRetryTimer = null;
          void this.initRedis();
        }, 15_000);
      }
    }
  }

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', async (ws, req) => {
      try {
        const url = new URL(req.url || '/ws', 'http://localhost');
        const rawMatchId = url.searchParams.get('matchId') || 'demo';
        const sinceParam = url.searchParams.get('since');
        const since =
          sinceParam !== null && !Number.isNaN(Number(sinceParam))
            ? Math.max(0, Math.floor(Number(sinceParam)))
            : 0;

        const match = await resolveMatch(pool, rawMatchId);
        if (!match) {
          ws.send(JSON.stringify({ type: 'error', error: 'Match not found' }));
          ws.close(1008, 'Match not found');
          return;
        }

        const session: ClientSession = {
          ws,
          matchId: match.id,
          ready: false,
          isAlive: true,
          lastSentSeq: since,
          pendingQueue: []
        };
        this.clients.add(session);

        ws.on('pong', () => {
          session.isAlive = true;
        });
        ws.on('close', () => {
          this.clients.delete(session);
        });
        ws.on('error', () => {
          this.clients.delete(session);
        });

        // Replay all missed balls strictly ordered by seq > since BEFORE live events
        const { rows } = await pool.query(
          `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC`,
          [match.id, since]
        );

        if (ws.readyState !== WebSocket.OPEN) {
          this.clients.delete(session);
          return;
        }

        for (const row of rows) {
          const ball = mapBallRow(row);
          if (ball.seq > session.lastSentSeq) {
            ws.send(
              JSON.stringify({
                type: 'ball',
                seq: ball.seq,
                matchId: match.id,
                ball
              })
            );
            session.lastSentSeq = ball.seq;
          }
        }

        // Flush any live events buffered during async DB replay, deduplicated
        for (const evt of session.pendingQueue) {
          this.sendToSession(session, evt, JSON.stringify(evt));
        }
        session.pendingQueue = [];
        session.ready = true;
      } catch (err) {
        console.error('WS connection error:', err);
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, 'Internal error');
        }
      }
    });

    this.heartbeatTimer = setInterval(() => {
      for (const session of this.clients) {
        if (session.ws.readyState !== WebSocket.OPEN || !session.isAlive) {
          session.ws.terminate();
          this.clients.delete(session);
          continue;
        }
        session.isAlive = false;
        session.ws.ping();
      }
    }, 25_000);
  }

  private sendToSession(session: ClientSession, event: WsEvent, serialized: string): void {
    if (session.ws.readyState !== WebSocket.OPEN) return;
    if (event.type === 'ball') {
      if (event.seq <= session.lastSentSeq) return;
      session.lastSentSeq = event.seq;
    }
    session.ws.send(serialized);
  }

  private dispatchLocal(event: WsEvent, preSerialized?: string): void {
    // Serialize once per broadcast instead of once per connected client
    const serialized = preSerialized ?? JSON.stringify(event);
    for (const session of this.clients) {
      if (session.matchId !== event.matchId) continue;
      if (!session.ready) {
        session.pendingQueue.push(event);
      } else {
        this.sendToSession(session, event, serialized);
      }
    }
  }

  async broadcast(event: WsEvent): Promise<void> {
    const serialized = JSON.stringify(event);
    if (this.redisPub?.isOpen) {
      try {
        await this.redisPub.publish(`krikbuzz:match:${event.matchId}`, serialized);
        return;
      } catch {
        // Fallback to local dispatch
      }
    }
    this.dispatchLocal(event, serialized);
  }

  async close(): Promise<void> {
    this.closing = true;
    if (this.redisRetryTimer) {
      clearTimeout(this.redisRetryTimer);
      this.redisRetryTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.wss) {
      for (const s of this.clients) {
        s.ws.terminate();
      }
      this.clients.clear();
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
      this.wss = null;
    }
    if (this.redisPub?.isOpen) await this.redisPub.quit();
    if (this.redisSub?.isOpen) await this.redisSub.quit();
  }
}

export const wsHub = new MatchWsHub();
