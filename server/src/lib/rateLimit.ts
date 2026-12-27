import { wsHub } from '../ws/hub.js';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

const memoryBuckets = new Map<string, number[]>();
let lastPruneMs = 0;

// Atomic Redis sliding-window script: eliminates TOCTOU race between ZCARD and ZADD
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_hits = tonumber(ARGV[3])
local member = ARGV[4]
local should_commit = tonumber(ARGV[5])

redis.call('ZREMRANGEBYSCORE', key, 0, now - window_ms)
local count = redis.call('ZCARD', key)
if count >= max_hits then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldest_score = now
  if #oldest >= 2 then
    oldest_score = tonumber(oldest[2])
  end
  local retry_ms = window_ms - (now - oldest_score)
  local retry_sec = math.max(1, math.ceil(retry_ms / 1000))
  return {0, retry_sec}
end
if should_commit == 1 then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window_ms + 2000)
end
return {1, 0}
`;

function pruneMemoryBuckets(nowMs: number, maxAgeMs = 120_000): void {
  if (nowMs - lastPruneMs < 30_000) return;
  lastPruneMs = nowMs;
  for (const [k, list] of memoryBuckets.entries()) {
    const active = list.filter((t) => nowMs - t < maxAgeMs);
    if (active.length === 0) memoryBuckets.delete(k);
    else memoryBuckets.set(k, active);
  }
}

export function clearMemoryRateLimits(): void {
  memoryBuckets.clear();
}

export function peekMemoryRateLimit(
  key: string,
  maxHits: number,
  windowMs: number,
  nowMs = Date.now()
): RateLimitResult {
  pruneMemoryBuckets(nowMs, Math.max(windowMs * 2, 60_000));
  const list = (memoryBuckets.get(key) || []).filter((t) => nowMs - t < windowMs);
  if (list.length >= maxHits) {
    const oldest = list[0];
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (nowMs - oldest)) / 1000))
    };
  }
  memoryBuckets.set(key, list);
  return { allowed: true };
}

export function recordMemoryRateLimit(key: string, nowMs = Date.now()): void {
  const list = memoryBuckets.get(key) || [];
  list.push(nowMs);
  memoryBuckets.set(key, list);
}

export function checkMemoryRateLimit(
  key: string,
  maxHits: number,
  windowMs: number,
  nowMs = Date.now()
): RateLimitResult {
  const peek = peekMemoryRateLimit(key, maxHits, windowMs, nowMs);
  if (!peek.allowed) return peek;
  recordMemoryRateLimit(key, nowMs);
  return { allowed: true };
}

export async function checkSharedRateLimit(
  namespace: string,
  subject: string,
  maxHits: number,
  windowMs: number,
  commit = true
): Promise<RateLimitResult> {
  const key = `krikbuzz:rl:${namespace}:${subject}`;
  const now = Date.now();
  const redis = wsHub.getRedisClient();

  if (redis?.isOpen) {
    try {
      const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
      const res = (await redis.eval(SLIDING_WINDOW_LUA, {
        keys: [key],
        arguments: [String(now), String(windowMs), String(maxHits), member, commit ? '1' : '0']
      })) as [number, number];
      if (Array.isArray(res) && Number(res[0]) === 0) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Number(res[1]) || 1) };
      }
      return { allowed: true };
    } catch {
      // Fallback to in-memory limiter if Redis hiccups
    }
  }

  return commit
    ? checkMemoryRateLimit(key, maxHits, windowMs, now)
    : peekMemoryRateLimit(key, maxHits, windowMs, now);
}
