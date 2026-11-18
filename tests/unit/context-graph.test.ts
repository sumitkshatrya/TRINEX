import { test, describe } from 'node:test';
import assert from 'node:assert';
import { DigitalContextGraph } from '@deskpilot/context-graph';

describe('Digital Context Graph Tests', () => {
  const graph = new DigitalContextGraph();

  test('should insert nodes and connect them with edges', () => {
    const appNode = graph.addNode({
      id: 'app_vscode',
      type: 'application',
      name: 'Visual Studio Code',
      path: 'C:\\Program Files\\Microsoft VS Code\\Code.exe'
    });

    const projectNode = graph.addNode({
      id: 'proj_deskpilot',
      type: 'project',
      name: 'DeskPilot AI',
      path: 'D:\\DESKPILOT AI'
    });

    const edge = graph.addEdge({
      sourceId: appNode.id,
      targetId: projectNode.id,
      relation: 'owns',
      weight: 1.0,
      metadata: {}
    });

    assert.strictEqual(edge.sourceId, 'app_vscode');
    assert.strictEqual(edge.targetId, 'proj_deskpilot');

    const connected = graph.getConnectedNodes('app_vscode');
    assert.strictEqual(connected.length, 1);
    assert.strictEqual(connected[0]?.id, 'proj_deskpilot');
  });

  test('should search nodes by name, path or type', () => {
    const results = graph.search('visual studio');
    assert.strictEqual(results.length, 1);
    assert.strictEqual(results[0]?.name, 'Visual Studio Code');
  });
});
