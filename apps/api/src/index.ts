import express from 'express';
import cors from 'cors';
import http from 'node:http';
import dotenv from 'dotenv';
import { globalState } from './state.js';
import { WebSocketManager } from './websocket.js';
import { createHealthRouter } from './routes/health.js';
import { createAppsRouter } from './routes/apps.js';
import { createMissionsRouter } from './routes/missions.js';
import { createToolsRouter } from './routes/tools.js';
import { createPermissionsRouter } from './routes/permissions.js';
import { createResourcesRouter } from './routes/resources.js';
import { createMemoryRouter } from './routes/memory.js';
import { createAuditRouter } from './routes/audit.js';
import { createVoiceRouter } from './routes/voice.js';
import { createSkillsRouter } from './routes/skills.js';

dotenv.config();

// Top-level Process Safety Boundaries (prevents child process or network unhandled errors from terminating daemon)
process.on('uncaughtException', (err: any) => {
  console.error('[DeskPilot API] Intercepted Uncaught Exception safely:', err?.message || err);
});

process.on('unhandledRejection', (reason: any) => {
  console.error('[DeskPilot API] Intercepted Unhandled Rejection safely:', reason?.message || reason);
});

const app = express();
const server = http.createServer(app);
const port = process.env.PORT || 4000;

// Security and middleware
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '10mb' }));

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

app.use('/api/v1', apiV1);

// Error Handling Middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled API Error:', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Internal Server Error'
  });
});

// Start Server
if (process.env.NODE_ENV !== 'test') {
  server.listen(port, () => {
    console.log(`[DeskPilot AI API] Running on http://localhost:${port}`);
    console.log(`[DeskPilot AI API] WebSockets available on ws://localhost:${port}/ws`);
  });
}

export { app, server, globalState, wsManager };
