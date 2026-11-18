import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'node:http';
import { WsEventNames, WsMessage } from '@deskpilot/shared-types';
import { AppState } from './state.js';

export class WebSocketManager {
  private wss: WebSocketServer | null = null;
  private clients: Set<WebSocket> = new Set();

  constructor(private state: AppState) {
    // Listen to mission engine events and broadcast
    this.state.missionEngine.onEvent((event, mission, step) => {
      this.broadcast(event, { mission, step });

      // Update Orb state based on mission status
      let orbState = 'idle';
      switch (mission.status) {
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
  }

  public attach(server: Server): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws: WebSocket) => {
      this.clients.add(ws);

      // Send initial welcome & status
      this.send(ws, WsEventNames.AGENT_STATUS, {
        status: 'online',
        emergencyStop: this.state.permissionEngine.isEmergencyStopActive(),
        totalTools: this.state.toolRegistry.list().length
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });

      ws.on('error', (err) => {
        console.error('WebSocket error:', err);
        this.clients.delete(ws);
      });
    });
  }

  public broadcast(event: string, payload: any): void {
    const msg: WsMessage = {
      event,
      timestamp: new Date().toISOString(),
      payload
    };
    const serialized = JSON.stringify(msg);

    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(serialized);
        } catch {
          this.clients.delete(client);
        }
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
}
