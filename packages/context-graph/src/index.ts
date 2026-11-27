import {
  ContextNode,
  ContextEdge,
  ContextNodeType,
  ContextEdgeType,
  ContextGraphSnapshot
} from '@deskpilot/shared-types';

export class DigitalContextGraph {
  private nodes: Map<string, ContextNode> = new Map();
  private edges: Map<string, ContextEdge> = new Map();

  public addNode(
    data: Omit<
      ContextNode,
      'discoveredAt' | 'updatedAt' | 'isStale' | 'isAuthorized' | 'metadata' | 'source'
    > & {
      isAuthorized?: boolean;
      metadata?: Record<string, any>;
      source?: string;
    }
  ): ContextNode {
    const now = new Date().toISOString();
    const existing = this.nodes.get(data.id);

    const node: ContextNode = {
      ...data,
      source: data.source ?? 'local',
      metadata: data.metadata ?? {},
      isAuthorized: data.isAuthorized ?? true,
      isStale: false,
      discoveredAt: existing ? existing.discoveredAt : now,
      updatedAt: now
    };

    this.nodes.set(node.id, node);
    return node;
  }

  public updateNode(id: string, updates: Partial<ContextNode>): ContextNode | undefined {
    const existing = this.nodes.get(id);
    if (!existing) return undefined;

    const updated: ContextNode = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.nodes.set(id, updated);
    return updated;
  }

  public removeNode(id: string): boolean {
    const existed = this.nodes.delete(id);
    if (existed) {
      // Remove attached edges
      for (const [edgeId, edge] of this.edges.entries()) {
        if (edge.sourceId === id || edge.targetId === id) {
          this.edges.delete(edgeId);
        }
      }
    }
    return existed;
  }

  public getNode(id: string): ContextNode | undefined {
    return this.nodes.get(id);
  }

  public findNodesByType(type: ContextNodeType): ContextNode[] {
    return Array.from(this.nodes.values()).filter((n) => n.type === type);
  }

  public findNodes(predicate: (node: ContextNode) => boolean): ContextNode[] {
    return Array.from(this.nodes.values()).filter(predicate);
  }

  public addEdge(edgeData: Omit<ContextEdge, 'id'>): ContextEdge {
    const id = `edge_${edgeData.sourceId}_${edgeData.relation}_${edgeData.targetId}`;
    const edge: ContextEdge = {
      id,
      ...edgeData
    };
    this.edges.set(id, edge);
    return edge;
  }

  public getConnectedNodes(nodeId: string, relation?: ContextEdgeType): ContextNode[] {
    const connectedNodeIds = new Set<string>();

    for (const edge of this.edges.values()) {
      if (edge.sourceId === nodeId && (!relation || edge.relation === relation)) {
        connectedNodeIds.add(edge.targetId);
      }
      if (edge.targetId === nodeId && (!relation || edge.relation === relation)) {
        connectedNodeIds.add(edge.sourceId);
      }
    }

    const result: ContextNode[] = [];
    for (const id of connectedNodeIds) {
      const node = this.nodes.get(id);
      if (node) result.push(node);
    }
    return result;
  }

  public markStaleNodes(olderThanMs: number): number {
    const threshold = Date.now() - olderThanMs;
    let count = 0;

    for (const [id, node] of this.nodes.entries()) {
      const updatedTime = new Date(node.updatedAt).getTime();
      if (updatedTime < threshold && !node.isStale) {
        node.isStale = true;
        count++;
      }
    }
    return count;
  }

  public search(query: string): ContextNode[] {
    const q = query.toLowerCase().trim();
    if (!q) return Array.from(this.nodes.values());

    return Array.from(this.nodes.values()).filter((node) => {
      const matchName = node.name.toLowerCase().includes(q);
      const matchPath = node.path?.toLowerCase().includes(q) ?? false;
      const matchType = node.type.toLowerCase().includes(q);
      return matchName || matchPath || matchType;
    });
  }

  public getSnapshot(): ContextGraphSnapshot {
    return {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
      timestamp: new Date().toISOString()
    };
  }

  public clear(): void {
    this.nodes.clear();
    this.edges.clear();
  }
}
