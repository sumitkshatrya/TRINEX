import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import type {} from './request-telemetry.js';

export function validateBody<T>(schema: z.ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({
        success: false,
        error: 'Invalid request: Request body must be a valid JSON object',
        requestId: req.id,
        timestamp: new Date().toISOString()
      });
      return;
    }

    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issue = result.error.issues[0];
      const message = issue
        ? `Validation error at '${issue.path.join('.')}': ${issue.message}`
        : 'Validation failed for request body';

      res.status(400).json({
        success: false,
        error: message,
        validationIssues: result.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
          code: i.code
        })),
        requestId: req.id,
        timestamp: new Date().toISOString()
      });
      return;
    }

    req.body = result.data;
    next();
  };
}

export function validateQuery<T>(schema: z.ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const issue = result.error.issues[0];
      const message = issue
        ? `Query validation error at '${issue.path.join('.')}': ${issue.message}`
        : 'Validation failed for query parameters';

      res.status(400).json({
        success: false,
        error: message,
        validationIssues: result.error.issues,
        requestId: req.id,
        timestamp: new Date().toISOString()
      });
      return;
    }

    req.query = result.data as any;
    next();
  };
}

export function validateParams<T>(schema: z.ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      const issue = result.error.issues[0];
      const message = issue
        ? `Path parameter validation error at '${issue.path.join('.')}': ${issue.message}`
        : 'Validation failed for path parameters';

      res.status(400).json({
        success: false,
        error: message,
        validationIssues: result.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
          code: i.code
        })),
        requestId: req.id,
        timestamp: new Date().toISOString()
      });
      return;
    }

    req.params = result.data as any;
    next();
  };
}
