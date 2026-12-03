import { WebSocket } from 'ws';

interface PendingRelayRequest {
  userId: string;
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export interface ConnectedLocalAgent {
  userId: string;
  deviceId: string;
  ws: WebSocket;
  connectedAt: string;
}

export class DeviceRelayManager {
  private agents = new Map<string, ConnectedLocalAgent>();
  private pending = new Map<string, PendingRelayRequest>();

  private key(userId: string, deviceId: string): string {
    return `${userId}:${deviceId}`;
  }

  public registerConnection(userId: string, deviceId: string, ws: WebSocket): void {
    const k = this.key(userId, deviceId);
    this.agents.set(k, {
      userId,
      deviceId,
      ws,
      connectedAt: new Date().toISOString()
    });
  }

  public unregisterConnection(ws: WebSocket): void {
    for (const [k, agent] of this.agents.entries()) {
      if (agent.ws === ws) {
        this.agents.delete(k);
      }
    }
  }

  public getOnlineDevicesForUser(userId: string): ConnectedLocalAgent[] {
    const list: ConnectedLocalAgent[] = [];
    for (const agent of this.agents.values()) {
      if (agent.userId === userId && agent.ws.readyState === WebSocket.OPEN) {
        list.push(agent);
      }
    }
    return list;
  }

  public handleDeviceResponse(userId: string, message: any): boolean {
    if (!message || message.type !== 'device.rpc_response' || typeof message.requestId !== 'string') {
      return false;
    }
    const pending = this.pending.get(message.requestId);
    if (!pending) return false;
    // Enforce tenant isolation: only the owning user's socket may settle its RPC
    if (pending.userId !== userId || (message.userId && message.userId !== userId)) {
      return false;
    }

    clearTimeout(pending.timer);
    this.pending.delete(message.requestId);
    if (message.success) {
      pending.resolve(message.result);
    } else {
      pending.reject(new Error(message.error || 'Local device execution failed'));
    }
    return true;
  }

  public dispatchToDevice(
    userId: string,
    deviceId: string | undefined,
    action: string,
    payload: Record<string, any>,
    timeoutMs = 20000
  ): Promise<any> {
    const online = this.getOnlineDevicesForUser(userId);
    const target = deviceId
      ? online.find((a) => a.deviceId === deviceId)
      : online[0];

    if (!target) {
      return Promise.reject(
        new Error('No authenticated local TRINEX agent is currently online for this user.')
      );
    }

    const requestId = `rpc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Local device RPC '${action}' timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      if (typeof timer.unref === 'function') {
        timer.unref();
      }

      this.pending.set(requestId, { userId, resolve, reject, timer });
      try {
        target.ws.send(
          JSON.stringify({
            event: 'device.rpc_request',
            timestamp: new Date().toISOString(),
            payload: {
              requestId,
              action,
              data: payload
            }
          })
        );
      } catch (err: any) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(new Error(err?.message || 'Failed to dispatch RPC to local agent'));
      }
    });
  }
}
