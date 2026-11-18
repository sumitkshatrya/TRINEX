import React, { useState } from 'react';
import { Compass, RefreshCw, Search, Play, CheckCircle2, ShieldCheck, Activity, Layers } from 'lucide-react';
import { DiscoveredApp, ProcessInfo, ContextNode } from '@deskpilot/shared-types';

interface DigitalWorldExplorerProps {
  discoveredApps: DiscoveredApp[];
  processes: ProcessInfo[];
  contextNodes: ContextNode[];
  onRefreshApps: () => Promise<void>;
  onLaunchApp: (appName: string) => Promise<void>;
}

export const DigitalWorldExplorer: React.FC<DigitalWorldExplorerProps> = ({
  discoveredApps,
  processes,
  contextNodes,
  onRefreshApps,
  onLaunchApp
}) => {
  const [activeTab, setActiveTab] = useState<'apps' | 'processes' | 'graph'>('apps');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshApps();
    } finally {
      setIsRefreshing(false);
    }
  };

  const filteredApps = discoveredApps.filter(
    (a) =>
      a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.aliases.some((alias) => alias.toLowerCase().includes(searchQuery.toLowerCase())) ||
      a.source.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredProcesses = processes.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.windowTitle?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-background">
      {/* Explorer Header */}
      <div className="p-6 border-b border-border bg-surface/30 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Compass className="w-4 h-4 text-accent-cyan" />
            <span>Digital World Explorer</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Structured, permission-aware representation of your Windows applications, active processes, and project graph.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search applications, processes..."
              className="bg-surface-elevated border border-border text-xs rounded-lg pl-8 pr-3 py-1.5 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet w-60"
            />
          </div>

          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface hover:bg-surface-elevated border border-border text-xs text-gray-200 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Rescan Windows</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-6 border-b border-border/50 bg-surface/20 flex gap-2 pt-2">
        <button
          onClick={() => setActiveTab('apps')}
          className={`px-4 py-2 text-xs font-medium border-b-2 transition ${
            activeTab === 'apps'
              ? 'border-accent-violet text-accent-violet'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Discovered Applications ({discoveredApps.length})
        </button>
        <button
          onClick={() => setActiveTab('processes')}
          className={`px-4 py-2 text-xs font-medium border-b-2 transition ${
            activeTab === 'processes'
              ? 'border-accent-violet text-accent-violet'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Active Processes ({processes.length})
        </button>
        <button
          onClick={() => setActiveTab('graph')}
          className={`px-4 py-2 text-xs font-medium border-b-2 transition ${
            activeTab === 'graph'
              ? 'border-accent-violet text-accent-violet'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Context Graph Snapshot ({contextNodes.length})
        </button>
      </div>

      {/* Main Tab Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {activeTab === 'apps' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredApps.map((app) => (
              <div
                key={app.id}
                className="glass-panel p-4 rounded-xl space-y-3 hover:border-accent-violet/50 transition group"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-violet-950/40 border border-violet-800/40 flex items-center justify-center text-accent-violet font-semibold text-xs">
                      {app.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-white group-hover:text-accent-cyan transition truncate max-w-[150px]">
                        {app.name}
                      </h4>
                      <p className="text-[10px] text-gray-400 font-mono">{app.source}</p>
                    </div>
                  </div>

                  <button
                    onClick={() => onLaunchApp(app.name)}
                    className="p-1.5 rounded-lg bg-surface hover:bg-accent-violet text-gray-400 hover:text-white transition"
                    title={`Launch ${app.name}`}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>

                <div className="space-y-1 text-[11px] font-mono text-gray-400">
                  <p className="truncate text-gray-500" title={app.executablePath}>
                    {app.executablePath || 'Path managed by Windows'}
                  </p>
                  {app.publisher && <p className="text-gray-400 text-[10px]">By {app.publisher}</p>}
                </div>

                <div className="pt-2 border-t border-border/40 flex items-center justify-between text-[10px]">
                  <span className="flex items-center gap-1 text-emerald-400">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Authorized</span>
                  </span>
                  <span className="text-gray-500 font-mono">
                    {new Date(app.lastSeenAt).toLocaleTimeString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'processes' && (
          <div className="glass-panel rounded-xl overflow-hidden border border-border">
            <table className="w-full text-left text-xs text-gray-300">
              <thead className="bg-surface-elevated text-[11px] font-mono text-gray-400 uppercase border-b border-border">
                <tr>
                  <th className="p-3">PID</th>
                  <th className="p-3">Process Name</th>
                  <th className="p-3">Window Title</th>
                  <th className="p-3">Memory</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 font-mono text-xs">
                {filteredProcesses.map((proc) => (
                  <tr key={proc.pid} className="hover:bg-surface-elevated/40 transition">
                    <td className="p-3 text-cyan-400">{proc.pid}</td>
                    <td className="p-3 font-semibold text-white">{proc.name}</td>
                    <td className="p-3 text-gray-300 max-w-xs truncate">{proc.windowTitle || '-'}</td>
                    <td className="p-3 text-gray-400">{proc.memoryMb ? `${proc.memoryMb} MB` : '-'}</td>
                    <td className="p-3">
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                        Running
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'graph' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {contextNodes.map((node) => (
                <div key={node.id} className="glass-panel p-4 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase text-accent-cyan px-1.5 py-0.5 rounded bg-cyan-950/50 border border-cyan-800/50">
                      {node.type}
                    </span>
                    <span className="text-[10px] text-gray-500">
                      {node.isAuthorized ? 'Authorized' : 'Restricted'}
                    </span>
                  </div>
                  <h4 className="text-xs font-semibold text-white truncate">{node.name}</h4>
                  <p className="text-[11px] font-mono text-gray-400 truncate">{node.path || '-'}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
