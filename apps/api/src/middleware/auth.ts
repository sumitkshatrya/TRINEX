import crypto from 'node:crypto';
import { IncomingMessage } from 'node:http';
import { Request, Response, NextFunction } from 'express';
import { verifySignedToken } from '../services/tenant-manager.js';

export type AuthRole = 'admin' | 'operator' | 'viewer';

export interface AuthContext {
  authenticated: boolean;
  userId: string;
  role: AuthRole;
  deviceId?: string;
  method: 'bearer_token' | 'api_key' | 'user_session' | 'device_token' | 'local_dev_bypass';
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const ROLE_PRIORITY: Record<AuthRole, number> = {
  viewer: 1,
  operator: 2,
  admin: 3
};

function safeTokenCompare(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function extractRequestToken(req: Pick<Request, 'headers' | 'query'> | IncomingMessage): string | null {
  const headers = req.headers || {};
  const authHeader = typeof headers.authorization === 'string' ? headers.authorization.trim() : '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const apiKeyHeader = typeof headers['x-api-key'] === 'string' ? headers['x-api-key'].trim() : '';
  if (apiKeyHeader) return apiKeyHeader;

  const trinexTokenHeader =
    typeof headers['x-trinex-token'] === 'string' ? headers['x-trinex-token'].trim() : '';
  if (trinexTokenHeader) return trinexTokenHeader;

  if ('query' in req && req.query && typeof (req.query as any).token === 'string') {
    const qToken = (req.query as any).token.trim();
    if (qToken) return qToken;
  }

  if ('url' in req && typeof req.url === 'string' && req.url.includes('token=')) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      const qToken = parsed.searchParams.get('token')?.trim();
      if (qToken) return qToken;
    } catch {}
  }

  return null;
}

export function isAuthEnforced(): boolean {
  if (process.env.AUTH_REQUIRED === 'false') return false;
  if (process.env.AUTH_REQUIRED === 'true') return true;
  // Enforce authentication automatically if explicit API tokens are configured
  return Boolean(
    process.env.TRINEX_API_TOKEN?.trim() ||
      process.env.TRINEX_OPERATOR_TOKEN?.trim() ||
      process.env.TRINEX_VIEWER_TOKEN?.trim()
  );
}

export function resolveAuthContext(req: Pick<Request, 'headers' | 'query'> | IncomingMessage): {
  valid: boolean;
  context?: AuthContext;
  error?: string;
} {
  const adminToken = process.env.TRINEX_API_TOKEN?.trim() || '';
  const operatorToken = process.env.TRINEX_OPERATOR_TOKEN?.trim() || '';
  const viewerToken = process.env.TRINEX_VIEWER_TOKEN?.trim() || '';
  const localAgentToken = process.env.LOCAL_AGENT_AUTH_TOKEN?.trim() || '';

  const provided = extractRequestToken(req);

  if (provided) {
    if (adminToken && safeTokenCompare(provided, adminToken)) {
      return {
        valid: true,
        context: {
          authenticated: true,
          userId: 'admin',
          role: 'admin',
          method: 'bearer_token'
        }
      };
    }
    if (operatorToken && safeTokenCompare(provided, operatorToken)) {
      return {
        valid: true,
        context: {
          authenticated: true,
          userId: 'operator',
          role: 'operator',
          method: 'bearer_token'
        }
      };
    }
    if (localAgentToken && safeTokenCompare(provided, localAgentToken)) {
      return {
        valid: true,
        context: {
          authenticated: true,
          userId: 'local_agent',
          role: 'operator',
          method: 'device_token'
        }
      };
    }
    if (viewerToken && safeTokenCompare(provided, viewerToken)) {
      return {
        valid: true,
        context: {
          authenticated: true,
          userId: 'viewer',
          role: 'viewer',
          method: 'bearer_token'
        }
      };
    }

    const signedClaims = verifySignedToken(provided);
    if (signedClaims) {
      return {
        valid: true,
        context: {
          authenticated: true,
          userId: signedClaims.userId,
          role: signedClaims.role,
          deviceId: signedClaims.deviceId,
          method: signedClaims.kind === 'device' ? 'device_token' : 'user_session'
        }
      };
    }

    return {
      valid: false,
      error: 'Unauthorized: Invalid authentication token'
    };
  }

  if (isAuthEnforced()) {
    return {
      valid: false,
      error: 'Unauthorized: Missing Bearer token or x-api-key'
    };
  }

  return {
    valid: true,
    context: {
      authenticated: false,
      userId: 'default',
      role: 'operator',
      method: 'local_dev_bypass'
    }
  };
}

export function authenticateRequest(
  options: { allowPublicHealth?: boolean; allowPublicAuth?: boolean } = {}
) {
  const allowPublicHealth = options.allowPublicHealth ?? true;
  const allowPublicAuth = options.allowPublicAuth ?? true;
  return (req: Request, res: Response, next: NextFunction): void => {
    if (allowPublicHealth && (req.path === '/health' || req.path.startsWith('/health/'))) {
      return next();
    }

    if (allowPublicAuth && (req.path === '/auth/login' || req.path === '/auth/register')) {
      const provided = extractRequestToken(req);
      if (provided) {
        const result = resolveAuthContext(req);
        if (!result.valid || !result.context) {
          res.status(401).json({
            success: false,
            error: result.error || 'Unauthorized',
            requestId: req.id,
            timestamp: new Date().toISOString()
          });
          return;
        }
        req.auth = result.context;
      } else {
        req.auth = {
          authenticated: false,
          userId: 'anonymous',
          role: 'viewer',
          method: 'local_dev_bypass'
        };
      }
      return next();
    }

    const result = resolveAuthContext(req);
    if (!result.valid || !result.context) {
      res.status(401).json({
        success: false,
        error: result.error || 'Unauthorized',
        requestId: req.id,
        timestamp: new Date().toISOString()
      });
      return;
    }

    req.auth = result.context;
    next();
  };
}

export function requireRole(minimumRole: AuthRole) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // If router mounted directly in isolated unit test without authenticateRequest, resolve inline
    if (!req.auth) {
      const resolved = resolveAuthContext(req);
      if (!resolved.valid || !resolved.context) {
        res.status(401).json({
          success: false,
          error: resolved.error || 'Unauthorized',
          requestId: req.id,
          timestamp: new Date().toISOString()
        });
        return;
      }
      req.auth = resolved.context;
    }

    // In local dev bypass without auth enforcement, allow operator-level actions; admin-only checks still apply if authenticated as lower role
    if (req.auth.method === 'local_dev_bypass' && !isAuthEnforced()) {
      return next();
    }

    if (ROLE_PRIORITY[req.auth.role] < ROLE_PRIORITY[minimumRole]) {
      res.status(403).json({
        success: false,
        error: `Forbidden: '${minimumRole}' role required (current role: '${req.auth.role}')`,
        requestId: req.id,
        timestamp: new Date().toISOString()
      });
      return;
    }

    next();
  };
}

