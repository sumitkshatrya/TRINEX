import { Request, Response, NextFunction } from 'express';

// Augment Express Request type to include id and startTime
declare global {
  namespace Express {
    interface Request {
      id?: string;
      startTime?: number;
    }
  }
}

export function requestTelemetryMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = Date.now();
    req.startTime = start;

    // Use existing header or generate high-entropy correlation ID
    const requestId =
      (req.headers['x-request-id'] as string) ||
      `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    req.id = requestId;
    res.setHeader('X-Request-ID', requestId);

    // Safely inject X-Response-Time before headers are sent to the client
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

    // On response finish, calculate latency and emit telemetry log (never mutate headers here)
    res.on('finish', () => {
      const durationMs = Date.now() - start;
      if (process.env.NODE_ENV !== 'test') {
        const status = res.statusCode;
        const color =
          status >= 500 ? '\x1b[31m' : status >= 400 ? '\x1b[33m' : status >= 300 ? '\x1b[36m' : '\x1b[32m';
        const reset = '\x1b[0m';
        console.log(
          `[TRINEX API] ${req.method} ${req.originalUrl} ${color}${status}${reset} (${durationMs}ms) - ReqId: ${requestId}`
        );
      }
    });

    next();
  };
}
