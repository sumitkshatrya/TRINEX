import './env.js';
import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { globalState } from './state.js';
import { WebSocketManager } from './websocket.js';
import { createHealthRouter, setShuttingDown } from './routes/health.js';
import { createAppsRouter } from './routes/apps.js';
import { createMissionsRouter } from './routes/missions.js';
import { createToolsRouter } from './routes/tools.js';
import { createPermissionsRouter } from './routes/permissions.js';
import { createResourcesRouter } from './routes/resources.js';
import { createMemoryRouter } from './routes/memory.js';
import { createAuditRouter } from './routes/audit.js';
import { createVoiceRouter } from './routes/voice.js';
import { createSkillsRouter } from './routes/skills.js';
import { createAdvisorRouter } from './routes/advisor.js';
import { requestTelemetryMiddleware } from './middleware/request-telemetry.js';
import { securityHeadersMiddleware } from './middleware/security-headers.js';
import { createRateLimiter } from './middleware/rate-limiter.js';

// Remove duplicate dotenv.config() call (loaded before state initialization above)

// Top-level Process Safety Boundaries (prevents child process or network unhandled errors from terminating daemon)
process.on('uncaughtException', (err: any) => {
  console.error('[TRINEX API] Intercepted Uncaught Exception safely:', err?.message || err);
});

process.on('unhandledRejection', (reason: any) => {
  console.error('[TRINEX API] Intercepted Unhandled Rejection safely:', reason?.message || reason);
});

const app = express();
const server = http.createServer(app);
const port = process.env.PORT || 4000;

// Security and middleware
app.use(securityHeadersMiddleware());
const configuredOrigins = (
  process.env.ALLOWED_ORIGINS ||
  'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4000,http://127.0.0.1:4000,http://localhost:3000,http://127.0.0.1:3000,https://trinex-voiceagent.netlify.app,https://trinex-ai-yovz.netlify.app'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const isAllowedOrigin = (origin: string): boolean => {
  if (configuredOrigins.includes('*') || configuredOrigins.includes(origin)) {
    return true;
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return true;
  }
  if (/^https:\/\/(?:[a-z0-9-]+--)?trinex-[a-z0-9-]+\.(?:netlify\.app|netlify\.live)$/i.test(origin)) {
    return true;
  }
  return false;
};

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow same-origin/non-browser requests (no Origin) and Electron file:// ('null' origin)
      if (!origin || origin === 'null' || isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`Origin ${origin} not allowed by CORS policy`));
      }
    }
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(createRateLimiter());
app.use(requestTelemetryMiddleware());

// High-concurrency socket configuration
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.maxConnections = 5000;

// Attach WebSocket Manager
const wsManager = new WebSocketManager(globalState);
wsManager.attach(server);

// Versioned API Routes (/api/v1)
const apiV1 = express.Router();
apiV1.use(createHealthRouter(globalState));
apiV1.use(createAppsRouter(globalState));
apiV1.use(createMissionsRouter(globalState));
apiV1.use(createToolsRouter(globalState));
apiV1.use(createPermissionsRouter(globalState));
apiV1.use(createResourcesRouter(globalState));
apiV1.use(createMemoryRouter(globalState));
apiV1.use(createAuditRouter(globalState));
apiV1.use(createVoiceRouter(globalState));
apiV1.use(createSkillsRouter(globalState));
apiV1.use(createAdvisorRouter(globalState));

app.use('/api/v1', apiV1);

// 404 Catch-All Middleware (Enterprise JSON response)
app.use((req: express.Request, res: express.Response) => {
  res.status(404).json({
    success: false,
    error: `Not Found: Cannot ${req.method} ${req.originalUrl}`,
    requestId: req.id,
    timestamp: new Date().toISOString()
  });
});

// Error Handling Middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('[TRINEX API Unhandled Error]', err);
  const status = typeof err.status === 'number' ? err.status : 500;
  res.status(status).json({
    success: false,
    error: err.message || 'Internal Server Error',
    requestId: req.id,
    timestamp: new Date().toISOString()
  });
});

// Start Server
if (process.env.NODE_ENV !== 'test') {
  server.listen(port, () => {
    console.log(`[TRINEX AI API] Running on http://localhost:${port}`);
    console.log(`[TRINEX AI API] WebSockets available on ws://localhost:${port}/ws`);
  });
}

// Graceful Shutdown Handlers (SRE Production Standard)
const gracefulShutdown = (signal: string) => {
  console.log(`[TRINEX API] Received ${signal}, initiating graceful shutdown...`);
  setShuttingDown(true);
  void globalState.persistence.close();
  wsManager.close();

  server.close(() => {
    console.log('[TRINEX API] Server connections closed.');
    process.exit(0);
  });

  setTimeout(() => {
    console.error('[TRINEX API] Forced shutdown due to timeout.');
    process.exit(1);
  }, 10000).unref();
};

if (process.env.NODE_ENV !== 'test') {
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

export { app, server, globalState, wsManager };
