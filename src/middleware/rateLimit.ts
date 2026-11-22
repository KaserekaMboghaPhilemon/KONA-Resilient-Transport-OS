import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import Redis from 'ioredis';

export interface SlidingWindowDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  count: number;
}

export interface SlidingWindowStore {
  consume(
    key: string,
    nowMs: number,
    windowMs: number,
    limit: number,
  ): Promise<SlidingWindowDecision>;
  close?: () => Promise<void>;
}

export interface RateLimitOptions {
  limit: number;
  windowSeconds: number;
  namespace: string;
  redisUrl?: string;
  redisClient?: Redis;
  store?: SlidingWindowStore;
  allowMemoryFallback?: boolean;
  keyGenerator?: (request: Request) => string;
  now?: () => number;
  testMode?: boolean;
}

export class InMemorySlidingWindowStore implements SlidingWindowStore {
  private readonly windows = new Map<string, Array<number>>();

  async consume(
    key: string,
    nowMs: number,
    windowMs: number,
    limit: number,
  ): Promise<SlidingWindowDecision> {
    const cutoff = nowMs - windowMs;
    const timestamps = (this.windows.get(key) ?? []).filter((time) => time > cutoff);
    if (timestamps.length >= limit) {
      const oldest = timestamps[0] ?? nowMs;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)),
        count: timestamps.length,
      };
    }
    timestamps.push(nowMs);
    this.windows.set(key, timestamps);
    return {
      allowed: true,
      retryAfterSeconds: 0,
      count: timestamps.length,
    };
  }

  async close(): Promise<void> {
    this.windows.clear();
  }
}

const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window_ms)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry_ms = 1
  if oldest[2] then
    retry_ms = math.max(1, oldest[2] + window_ms - now)
  end
  redis.call('PEXPIRE', key, window_ms)
  return {0, count, math.ceil(retry_ms / 1000)}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window_ms)
return {1, count + 1, 0}
`;

export class RedisSlidingWindowStore implements SlidingWindowStore {
  constructor(private readonly redis: Redis) {}

  async consume(
    key: string,
    nowMs: number,
    windowMs: number,
    limit: number,
  ): Promise<SlidingWindowDecision> {
    const member = `${nowMs}:${createHash('sha256').update(`${key}:${nowMs}:${Math.random()}`).digest('hex')}`;
    const result = await this.redis.eval(
      SLIDING_WINDOW_SCRIPT,
      1,
      key,
      String(nowMs),
      String(windowMs),
      String(limit),
      member,
    ) as [number, number, number];
    return {
      allowed: Number(result[0]) === 1,
      count: Number(result[1]),
      retryAfterSeconds: Number(result[2]),
    };
  }

  async close(): Promise<void> {
    this.redis.disconnect();
  }
}

function normalizeIp(request: Request): string {
  const forwarded = request.headers['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  const candidate = first?.trim() || request.socket.remoteAddress || 'unknown';
  return candidate.replace(/^::ffff:/i, '').replace(/^\[|\]$/g, '');
}

function defaultKeyGenerator(request: Request): string {
  const identity = request.authIdentity?.userId;
  const subject = identity ?? normalizeIp(request);
  return createHash('sha256').update(subject).digest('hex');
}

export function rateLimit(options: RateLimitOptions): RequestHandler {
  if (!Number.isInteger(options.limit) || options.limit < 1) {
    throw new RangeError('Rate-limit limit must be a positive integer.');
  }
  if (!Number.isInteger(options.windowSeconds) || options.windowSeconds < 1) {
    throw new RangeError('Rate-limit window must be a positive integer.');
  }
  if (!options.namespace.trim()) {
    throw new RangeError('Rate-limit namespace is required.');
  }

  let store = options.store;
  let redis: Redis | null = null;
  if (!store) {
    const allowMemoryFallback =
      options.allowMemoryFallback === true ||
      (options.testMode === true && process.env.NODE_ENV !== 'production');
    if (options.redisClient) {
      store = new RedisSlidingWindowStore(options.redisClient);
    } else if (options.redisUrl?.trim()) {
      redis = new Redis(options.redisUrl.trim(), {
        lazyConnect: true,
        connectTimeout: 1_000,
        commandTimeout: 1_000,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
      });
      redis.on('error', () => undefined);
      store = new RedisSlidingWindowStore(redis);
    } else if (allowMemoryFallback) {
      store = new InMemorySlidingWindowStore();
    }
  }

  const keyGenerator = options.keyGenerator ?? defaultKeyGenerator;
  const windowMs = options.windowSeconds * 1000;
  const now = options.now ?? Date.now;

  return async (
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (!store) {
      if (process.env.NODE_ENV === 'production') {
        response.status(503).json({
          status: 'error',
          message: 'Rate limiting is unavailable.',
        });
      } else {
        next();
      }
      return;
    }

    try {
      const subjectKey = keyGenerator(request);
      const decision = await store.consume(
        `kona:ratelimit:${options.namespace}:${subjectKey}`,
        now(),
        windowMs,
        options.limit,
      );
      if (!decision.allowed) {
        response.setHeader('Retry-After', String(decision.retryAfterSeconds));
        response.status(429).json({
          status: 'error',
          message: 'Rate limit exceeded.',
          retryAfterSeconds: decision.retryAfterSeconds,
        });
        return;
      }
      next();
    } catch {
      if (options.allowMemoryFallback) {
        if (!(store instanceof InMemorySlidingWindowStore)) {
          store = new InMemorySlidingWindowStore();
        }
        try {
          const subjectKey = keyGenerator(request);
          const decision = await store.consume(
            `kona:ratelimit:${options.namespace}:${subjectKey}`,
            now(),
            windowMs,
            options.limit,
          );
          if (!decision.allowed) {
            response.setHeader('Retry-After', String(decision.retryAfterSeconds));
            response.status(429).json({
              status: 'error',
              message: 'Rate limit exceeded.',
              retryAfterSeconds: decision.retryAfterSeconds,
            });
            return;
          }
          next();
          return;
        } catch {
          next();
          return;
        }
      }
      if (process.env.NODE_ENV === 'production' || options.testMode !== true) {
        response.status(503).json({
          status: 'error',
          message: 'Rate limiting is unavailable.',
        });
        return;
      }
      next();
    }
  };
}
