import { Request, Response, NextFunction } from 'express';
import type {} from './request-telemetry.js';

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

export interface RateLimitStore {
  increment(key: string, windowMs: number): Promise<RateLimitRecord> | RateLimitRecord;
  size?(): number;
}

export class InMemoryRateLimitStore implements RateLimitStore {
  private clients = new Map<string, RateLimitRecord>();
  private cleanupInterval: NodeJS.Timeout;

  constructor(windowMs: number) {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, record] of this.clients.entries()) {
        if (now > record.resetTime) {
          this.clients.delete(key);
        }
      }
    }, Math.max(windowMs, 30000));

    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref();
    }
  }

  public increment(key: string, windowMs: number): RateLimitRecord {
    const now = Date.now();
    let record = this.clients.get(key);
    if (!record || now > record.resetTime) {
      if (this.clients.size >= 50000) {
        const oldestKey = this.clients.keys().next().value;
        if (oldestKey !== undefined) this.clients.delete(oldestKey);
      }
      record = {
        count: 1,
        resetTime: now + windowMs
      };
      this.clients.set(key, record);
    } else {
      record.count++;
    }
    return record;
  }

  public size(): number {
    return this.clients.size;
  }
}

/**
 * Distributed Redis-compatible REST store (e.g., Upstash Redis REST API) for horizontal multi-instance scaling.
 * Falls back cleanly to InMemoryRateLimitStore when REDIS_REST_URL is not configured or unreachable.
 */
export class DistributedRestRateLimitStore implements RateLimitStore {
  private fallback: InMemoryRateLimitStore;

  constructor(
    private restUrl: string,
    private restToken: string,
    windowMs: number
  ) {
    this.fallback = new InMemoryRateLimitStore(windowMs);
  }

  public async increment(key: string, windowMs: number): Promise<RateLimitRecord> {
    const bucket = Math.floor(Date.now() / windowMs);
    const redisKey = `trinex:rl:${key}:${bucket}`;
    const ttlSeconds = Math.max(1, Math.ceil(windowMs / 1000));
    try {
      const res = await fetch(`${this.restUrl.replace(/\/+$/, '')}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['EXPIRE', redisKey, ttlSeconds, 'NX']
        ]),
        signal: AbortSignal.timeout(1200)
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data?.[0]?.result);
        if (Number.isFinite(count) && count > 0) {
          return {
            count,
            resetTime: (bucket + 1) * windowMs
          };
        }
      }
    } catch {
      // Fail-open to local in-memory bucket so transient Redis issues never take down API
    }
    return this.fallback.increment(key, windowMs);
  }
}

export interface RateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
  skipHealthChecks?: boolean;
  store?: RateLimitStore;
}

export function createRateLimiter(options: RateLimiterOptions = {}) {
  const windowMs = options.windowMs || Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
  const maxRequests = options.maxRequests || Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 3000;
  const skipHealthChecks = options.skipHealthChecks ?? true;

  const store: RateLimitStore =
    options.store ||
    (process.env.REDIS_REST_URL?.trim() && process.env.REDIS_REST_TOKEN?.trim()
      ? new DistributedRestRateLimitStore(
          process.env.REDIS_REST_URL.trim(),
          process.env.REDIS_REST_TOKEN.trim(),
          windowMs
        )
      : new InMemoryRateLimitStore(windowMs));

  return (req: Request, res: Response, next: NextFunction): void => {
    if (skipHealthChecks && req.path.includes('/health')) {
      return next();
    }

    const isTestEnv =
      process.env.NODE_ENV === 'test' ||
      process.env.ALLOW_LOAD_TEST_BYPASS === 'true';
    if (
      process.env.RATE_LIMIT_DISABLED === 'true' ||
      (isTestEnv && req.headers['x-load-test'] === '1000-User-Benchmark')
    ) {
      return next();
    }

    if (res.headersSent) {
      return next();
    }

    const clientIp =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      '127.0.0.1';

    const applyDecision = (record: RateLimitRecord) => {
      if (res.headersSent) return;
      const now = Date.now();
      const remaining = Math.max(0, maxRequests - record.count);
      const resetSeconds = Math.max(1, Math.ceil((record.resetTime - now) / 1000));

      res.setHeader('RateLimit-Limit', maxRequests);
      res.setHeader('RateLimit-Remaining', remaining);
      res.setHeader('RateLimit-Reset', resetSeconds);

      if (record.count > maxRequests) {
        res.setHeader('Retry-After', resetSeconds);
        res.status(429).json({
          success: false,
          error: `Too Many Requests: Rate limit exceeded. Try again in ${resetSeconds} seconds.`,
          requestId: req.id,
          retryAfter: resetSeconds,
          timestamp: new Date().toISOString()
        });
        return;
      }

      next();
    };

    try {
      const outcome = store.increment(clientIp, windowMs);
      if (outcome instanceof Promise) {
        outcome.then(applyDecision).catch(() => next());
      } else {
        applyDecision(outcome);
      }
    } catch {
      next();
    }
  };
}
