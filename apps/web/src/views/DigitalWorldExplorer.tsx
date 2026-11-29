import React, { useState } from 'react';
import { Compass, RefreshCw, Search, Play, ShieldCheck } from 'lucide-react';
import { DiscoveredApp, ProcessInfo, ContextNode } from '@deskpilot/shared-types';

interface DigitalWorldExplorerProps {
  discoveredApps: DiscoveredApp[];
  processes: ProcessInfo[];
  contextNodes: ContextNode[];
  onRefreshApps: () => Promise<void>;
  onLaunchApp: (appName: string) => Promise<void>;
  executionMode?: 'local_desktop' | 'cloud_global';
}

export const DigitalWorldExplorer: React.FC<DigitalWorldExplorerProps> = ({
  discoveredApps,
  processes,
  contextNodes,
  onRefreshApps,
  onLaunchApp,
  executionMode = 'local_desktop'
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
    <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-background">
      {/* Explorer Header */}
      <div className="p-4 sm:p-6 border-b border-border bg-surface/30 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shrink-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Compass className="w-4 h-4 text-accent-cyan shrink-0" />
            <span>Digital World Explorer</span>
          </h2>
            <p className="text-xs text-gray-400 mt-0.5 break-words">
              {executionMode === 'cloud_global'
                ? 'Structured, permission-aware representation of Cloud Web Apps, Global Runtime tools, and active processes.'
                : 'Structured, permission-aware representation of your Windows applications, active processes, and project graph.'}
            </p>
          </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full xl:w-auto shrink-0">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search applications, processes..."
              className="w-full sm:w-56 min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg pl-8 pr-3 py-1.5 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
            />
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface hover:bg-surface-elevated border border-border text-xs text-gray-200 transition disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{executionMode === 'cloud_global' ? 'Rescan Cloud Apps' : 'Rescan Windows'}</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 sm:px-6 border-b border-border/50 bg-surface/20 flex flex-wrap gap-1.5 sm:gap-2 pt-2 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('apps')}
          className={`min-h-[38px] px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-medium border-b-2 transition ${
            activeTab === 'apps'
              ? 'border-accent-violet text-accent-violet'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Apps ({discoveredApps.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('processes')}
          className={`min-h-[38px] px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-medium border-b-2 transition ${
            activeTab === 'processes'
              ? 'border-accent-violet text-accent-violet'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Active Processes ({processes.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('graph')}
          className={`min-h-[38px] px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-medium border-b-2 transition ${
            activeTab === 'graph'
              ? 'border-accent-violet text-accent-violet'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Context Graph ({contextNodes.length})
        </button>
      </div>

      {/* Main Tab Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {activeTab === 'apps' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
            {filteredApps.map((app) => (
              <div
                key={app.id}
                className="glass-panel p-4 rounded-xl space-y-3 hover:border-accent-violet/50 transition group min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 shrink-0 rounded-lg bg-violet-950/40 border border-violet-800/40 flex items-center justify-center text-accent-violet font-semibold text-xs">
                      {app.name.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold text-white group-hover:text-accent-cyan transition truncate">
                        {app.name}
                      </h4>
                      <p className="text-[10px] text-gray-400 font-mono truncate">{app.source}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onLaunchApp(app.name)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center p-1.5 rounded-lg bg-surface hover:bg-accent-violet text-gray-400 hover:text-white transition shrink-0"
                    title={`Launch ${app.name}`}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>

                <div className="space-y-1 text-[11px] font-mono text-gray-400">
                  <p className="truncate text-gray-500" title={app.executablePath}>
                    {app.executablePath || 'Path managed by Windows'}
                  </p>
                  {app.publisher && (
                    <p className="text-gray-400 text-[10px] truncate">By {app.publisher}</p>
                  )}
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
          <>
            {/* Mobile Card Layout */}
            <div className="md:hidden space-y-3">
              {filteredProcesses.map((proc) => (
                <div
                  key={proc.pid}
                  className="glass-panel p-3.5 rounded-xl space-y-2 border border-border"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-white font-mono break-all">
                        {proc.name}
                      </span>
                      <span className="ml-2 text-[11px] font-mono text-cyan-400">
                        PID {proc.pid}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shrink-0">
                      Running
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-300 font-mono break-words">
                    {proc.windowTitle || 'No active window title'}
                  </p>
                  <div className="text-[10px] text-gray-400 font-mono">
                    Memory: {proc.memoryMb ? `${proc.memoryMb} MB` : '-'}
                  </div>
                </div>
              ))}
            </div>

            {/* Tablet & Desktop Table Layout */}
            <div className="hidden md:block glass-panel rounded-xl overflow-hidden border border-border">
              <div className="overflow-x-auto">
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
                        <td className="p-3 text-cyan-400 whitespace-nowrap">{proc.pid}</td>
                        <td className="p-3 font-semibold text-white whitespace-nowrap">
                          {proc.name}
                        </td>
                        <td className="p-3 text-gray-300 max-w-xs truncate">
                          {proc.windowTitle || '-'}
                        </td>
                        <td className="p-3 text-gray-400 whitespace-nowrap">
                          {proc.memoryMb ? `${proc.memoryMb} MB` : '-'}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                            Running
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {activeTab === 'graph' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {contextNodes.map((node) => (
                <div key={node.id} className="glass-panel p-4 rounded-xl space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2">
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
