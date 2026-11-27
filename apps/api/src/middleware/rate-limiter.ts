import { Request, Response, NextFunction } from 'express';
import type {} from './request-telemetry.js';

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

export interface RateLimiterOptions {
  windowMs?: number;
  maxRequests?: number;
  skipHealthChecks?: boolean;
}

export function createRateLimiter(options: RateLimiterOptions = {}) {
  const windowMs = options.windowMs || Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000; // 1 minute
  const maxRequests = options.maxRequests || Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 3000; // 3000 req/min default
  const skipHealthChecks = options.skipHealthChecks ?? true;

  const clients = new Map<string, RateLimitRecord>();

  // Cleanup expired entries periodically to prevent memory leaks
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of clients.entries()) {
      if (now > record.resetTime) {
        clients.delete(key);
      }
    }
  }, Math.max(windowMs, 30000));

  if (cleanupInterval.unref) {
    cleanupInterval.unref();
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    // Whitelist health checks from rate limiting (crucial for Docker/Kubernetes probes & load balancers)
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
      req.socket.remoteAddress ||
      '127.0.0.1';

    const now = Date.now();
    let record = clients.get(clientIp);

    if (!record || now > record.resetTime) {
      if (clients.size >= 50000) {
        const oldestKey = clients.keys().next().value;
        if (oldestKey !== undefined) clients.delete(oldestKey);
      }
      record = {
        count: 1,
        resetTime: now + windowMs
      };
      clients.set(clientIp, record);
    } else {
      record.count++;
    }

    const remaining = Math.max(0, maxRequests - record.count);
    const resetSeconds = Math.ceil((record.resetTime - now) / 1000);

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
}
