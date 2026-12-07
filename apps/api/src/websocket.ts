import { WebSocketServer, WebSocket } from 'ws';
import { IncomingMessage, Server } from 'node:http';
import { WsEventNames, WsMessage } from '@deskpilot/shared-types';
import { AppState } from './state.js';
import { resolveAuthContext } from './middleware/auth.js';

export class WebSocketManager {
  private wss: WebSocketServer | null = null;
  private clients: Set<WebSocket> = new Set();
  private pingInterval: NodeJS.Timeout | null = null;
  private originChecker: ((origin: string) => boolean) | null = null;

  constructor(private state: AppState, originChecker?: (origin: string) => boolean) {
    this.originChecker = originChecker || null;

    // Listen to mission engine events and broadcast
    this.state.missionEngine.onEvent((event, mission, step) => {
      this.broadcast(event, { mission, step });

      const clientAction =
        step?.result?.output?.clientAction || step?.result?.output?.data?.clientAction;
      if (event === 'mission.step_completed' && clientAction?.type === 'open_url' && clientAction.url) {
        this.broadcast('client.action', {
          missionId: mission?.id,
          stepId: step?.id,
          clientAction
        });
      }

      let orbState = 'idle';
      switch (mission?.status) {
        case 'planning':
          orbState = 'planning';
          break;
        case 'awaiting_approval':
          orbState = 'awaiting_approval';
          break;
        case 'executing':
          orbState = 'executing';
          break;
        case 'verifying':
          orbState = 'verifying';
          break;
        case 'completed':
          orbState = 'completed';
          break;
        case 'failed':
          orbState = 'failed';
          break;
        default:
          orbState = 'idle';
      }

      this.broadcast(WsEventNames.ORB_STATE, { orbState });
    });

    // Broadcast voice config & playback cancellation scoped to target user when present
    this.state.voiceSessionManager.onEvent((event, payload) => {
      const targetUserId = typeof payload?.userId === 'string' ? payload.userId : undefined;
      this.broadcast(event, payload, targetUserId);
    });
  }

  public getConnectedClientCount(): number {
    return this.clients.size;
  }

  public attach(server: Server): void {
    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: 64 * 1024,
      verifyClient: (info: { origin: string; req: IncomingMessage }, done) => {
        const origin = info.origin;
        if (origin && origin !== 'null' && this.originChecker && !this.originChecker(origin)) {
          done(false, 403, 'Origin not allowed');
          return;
        }
        const authResult = resolveAuthContext(info.req);
        if (!authResult.valid) {
          done(false, 401, authResult.error || 'Unauthorized WebSocket connection');
          return;
        }
        (info.req as any).__wsAuth = authResult.context;
        done(true);
      }
    });

    this.wss.on('connection', (ws: WebSocket & { isAlive?: boolean; userId?: string; deviceId?: string }, req) => {
      ws.isAlive = true;
      const authCtx = (req as any).__wsAuth;
      ws.userId = authCtx?.userId || 'default';
      ws.deviceId = authCtx?.deviceId;
      this.clients.add(ws);

      if (ws.deviceId) {
        this.state.deviceRelayManager.registerConnection(ws.userId!, ws.deviceId, ws);
        this.state.tenantManager.heartbeatDevice(ws.userId!, ws.deviceId);
        this.broadcast(WsEventNames.DEVICE_CONNECTED, {
          userId: ws.userId,
          deviceId: ws.deviceId
        });
      }

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', (raw) => {
        if (!ws.deviceId) return;
        try {
          const parsed = JSON.parse(String(raw));
          this.state.deviceRelayManager.handleDeviceResponse(ws.userId!, parsed);
        } catch {}
      });

      // Send initial welcome & status
      this.send(ws, WsEventNames.AGENT_STATUS, {
        status: 'online',
        emergencyStop: this.state.permissionEngine.isEmergencyStopActive(),
        totalTools: this.state.toolRegistry.list().length
      });

      ws.on('close', () => {
        this.clients.delete(ws);
        this.state.deviceRelayManager.unregisterConnection(ws);
      });

      ws.on('error', (err) => {
        console.error('WebSocket client error:', err.message);
        this.clients.delete(ws);
        this.state.deviceRelayManager.unregisterConnection(ws);
      });
    });

    // 30s Heartbeat KeepAlive Ping-Pong (prevents silent TCP proxy drops)
    this.pingInterval = setInterval(() => {
      for (const client of this.clients) {
        const socket = client as WebSocket & { isAlive?: boolean };
        if (socket.isAlive === false) {
          this.clients.delete(socket);
          socket.terminate();
          continue;
        }
        socket.isAlive = false;
        socket.ping();
      }
    }, 30000);

    if (this.pingInterval.unref) {
      this.pingInterval.unref();
    }

    this.wss.on('close', () => {
      if (this.pingInterval) {
        clearInterval(this.pingInterval);
        this.pingInterval = null;
      }
    });
  }

  public broadcast(event: string, payload: any, targetUserId?: string): void {
    const msg: WsMessage = {
      event,
      timestamp: new Date().toISOString(),
      payload
    };
    const serialized = JSON.stringify(msg);

    for (const client of this.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (targetUserId && targetUserId !== 'default') {
        const clientUser = (client as WebSocket & { userId?: string }).userId;
        if (clientUser !== targetUserId && clientUser !== 'admin') {
          continue;
        }
      }
      try {
        client.send(serialized);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  public send(ws: WebSocket, event: string, payload: any): void {
    if (ws.readyState === WebSocket.OPEN) {
      const msg: WsMessage = {
        event,
        timestamp: new Date().toISOString(),
        payload
      };
      ws.send(JSON.stringify(msg));
    }
  }

  public close(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    for (const client of this.clients) {
      try {
        client.terminate();
      } catch {}
    }
    this.clients.clear();
    if (this.wss) {
      try {
        this.wss.close();
      } catch {}
      this.wss = null;
    }
  }
}
