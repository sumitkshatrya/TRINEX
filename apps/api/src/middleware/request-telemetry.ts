import { Request, Response, NextFunction } from 'express';

declare global {
  namespace Express {
    interface Request {
      id?: string;
      startTime?: number;
    }
  }
}

class MetricsCollector {
  public totalRequests = 0;
  public activeRequests = 0;
  public errorCount4xx = 0;
  public errorCount5xx = 0;
  public rateLimitedCount = 0;
  private recentLatenciesMs: number[] = [];

  public recordFinish(status: number, durationMs: number): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    if (status >= 500) this.errorCount5xx += 1;
    else if (status >= 400) this.errorCount4xx += 1;
    if (status === 429) this.rateLimitedCount += 1;

    this.recentLatenciesMs.push(durationMs);
    if (this.recentLatenciesMs.length > 500) {
      this.recentLatenciesMs.shift();
    }
  }

  public getSnapshot() {
    const sorted = [...this.recentLatenciesMs].sort((a, b) => a - b);
    const p50 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0;
    const p95 = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    const avg =
      sorted.length > 0
        ? Math.round((sorted.reduce((acc, v) => acc + v, 0) / sorted.length) * 100) / 100
        : 0;
    return {
      totalRequests: this.totalRequests,
      activeRequests: this.activeRequests,
      errorCount4xx: this.errorCount4xx,
      errorCount5xx: this.errorCount5xx,
      rateLimitedCount: this.rateLimitedCount,
      latencyMs: { p50, p95, avg, sampleSize: sorted.length }
    };
  }
}

export const apiMetrics = new MetricsCollector();

export function requestTelemetryMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = Date.now();
    req.startTime = start;
    apiMetrics.totalRequests += 1;
    apiMetrics.activeRequests += 1;

    const requestId =
      (req.headers['x-request-id'] as string) ||
      `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    req.id = requestId;
    res.setHeader('X-Request-ID', requestId);

    const originalEnd = res.end;
    res.end = function (this: any, ...args: any[]) {
      if (!res.headersSent) {
        const durationMs = Date.now() - start;
        try {
          res.setHeader('X-Response-Time', `${durationMs}ms`);
        } catch {}
      }
      return (originalEnd as any).apply(this, args);
    };

    let recorded = false;
    const finalize = () => {
      if (recorded) return;
      recorded = true;
      const durationMs = Date.now() - start;
      apiMetrics.recordFinish(res.statusCode, durationMs);

      if (process.env.NODE_ENV !== 'test') {
        const status = res.statusCode;
        const color =
          status >= 500 ? '\x1b[31m' : status >= 400 ? '\x1b[33m' : status >= 300 ? '\x1b[36m' : '\x1b[32m';
        const reset = '\x1b[0m';
        console.log(
          `[TRINEX API] ${req.method} ${req.originalUrl} ${color}${status}${reset} (${durationMs}ms) - ReqId: ${requestId}`
        );
      }
    };

    res.on('finish', finalize);
    res.on('close', finalize);

    next();
  };
}
