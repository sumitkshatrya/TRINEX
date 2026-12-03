import React, { useState, useEffect, useCallback } from 'react';
import {
  Compass,
  RefreshCw,
  Search,
  Play,
  ShieldCheck,
  FolderGit2,
  Plus,
  Cpu,
  FileCode2,
  Terminal,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import {
  DiscoveredApp,
  ProcessInfo,
  ContextNode,
  ProjectRecord,
  DetectedIDE,
  ProjectAnalysisReport,
  GeneratedFixingPrompt,
  WorkspaceRoot
} from '@deskpilot/shared-types';

interface DigitalWorldExplorerProps {
  discoveredApps: DiscoveredApp[];
  processes: ProcessInfo[];
  contextNodes: ContextNode[];
  onRefreshApps: () => Promise<void>;
  onLaunchApp: (appName: string) => Promise<void>;
  executionMode?: 'local_desktop' | 'cloud_global';
}

function getExplorerApiBase(): string {
  try {
    const custom = window.localStorage?.getItem('trinex_api_base')?.trim();
    if (custom) return custom.replace(/\/+$/, '');
  } catch {}
  try {
    const envBase = (import.meta as any).env?.VITE_API_BASE;
    if (envBase && /^https?:\/\/.+/i.test(String(envBase))) {
      return String(envBase).trim().replace(/\/+$/, '');
    }
  } catch {}
  if (
    typeof window !== 'undefined' &&
    (window.location.protocol === 'file:' ||
      window.location.port === '5173' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1')
  ) {
    return 'http://localhost:4000';
  }
  return '';
}

async function explorerFetch(path: string, init: RequestInit = {}) {
  const base = getExplorerApiBase();
  const headers = new Headers(init.headers || {});
  try {
    const token = window.localStorage?.getItem('trinex_api_token')?.trim();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  } catch {}
  return fetch(`${base}${path}`, { ...init, headers });
}

export const DigitalWorldExplorer: React.FC<DigitalWorldExplorerProps> = ({
  discoveredApps,
  processes,
  contextNodes,
  onRefreshApps,
  onLaunchApp,
  executionMode = 'local_desktop'
}) => {
  const [activeTab, setActiveTab] = useState<'apps' | 'projects' | 'processes' | 'graph'>('apps');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Universal Engineering Workspace State
  const [workspaces, setWorkspaces] = useState<WorkspaceRoot[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [ides, setIdes] = useState<DetectedIDE[]>([]);
  const [newWorkspacePath, setNewWorkspacePath] = useState('');
  const [selectedIdeId, setSelectedIdeId] = useState('');
  const [activeReport, setActiveReport] = useState<ProjectAnalysisReport | null>(null);
  const [activePrompt, setActivePrompt] = useState<GeneratedFixingPrompt | null>(null);
  const [engStatus, setEngStatus] = useState<string | null>(null);
  const [isEngBusy, setIsEngBusy] = useState(false);

  const loadEngineeringData = useCallback(async () => {
    try {
      const [wsRes, projRes, ideRes] = await Promise.all([
        explorerFetch('/api/v1/workspaces'),
        explorerFetch('/api/v1/projects'),
        explorerFetch('/api/v1/ides')
      ]);
      const wsJson = await wsRes.json().catch(() => null);
      const projJson = await projRes.json().catch(() => null);
      const ideJson = await ideRes.json().catch(() => null);
      if (wsJson?.success) setWorkspaces(wsJson.workspaces || []);
      if (projJson?.success) setProjects(projJson.projects || []);
      if (ideJson?.success) setIdes((ideJson.ides || []).filter((i: DetectedIDE) => i.installed));
    } catch {}
  }, []);

  useEffect(() => {
    void loadEngineeringData();
  }, [loadEngineeringData]);

  const handleAddWorkspaceAndDiscover = async () => {
    const clean = newWorkspacePath.trim();
    if (!clean) return;
    setIsEngBusy(true);
    setEngStatus(null);
    try {
      const wsRes = await explorerFetch('/api/v1/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: clean })
      });
      const wsData = await wsRes.json();
      if (!wsData.success) {
        setEngStatus(wsData.error || 'Failed to authorize workspace');
        return;
      }
      setNewWorkspacePath('');
      const discRes = await explorerFetch('/api/v1/projects/discover', { method: 'POST' });
      const discData = await discRes.json();
      if (discData.success) {
        setProjects(discData.projects || []);
        setEngStatus(`Discovered ${discData.count} project(s) inside authorized workspaces.`);
      }
      await loadEngineeringData();
    } catch (err: any) {
      setEngStatus(err?.message || 'Workspace scan failed');
    } finally {
      setIsEngBusy(false);
    }
  };

  const handleOpenProjectInIde = async (proj: ProjectRecord) => {
    setIsEngBusy(true);
    setEngStatus(null);
    try {
      const res = await explorerFetch(`/api/v1/projects/${proj.id}/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ideQuery: selectedIdeId || proj.preferredIdeId })
      });
      const data = await res.json();
      setEngStatus(
        data.success
          ? `Opened ${proj.name} in ${data.ide?.name || 'IDE'}.`
          : data.error || 'Unable to launch IDE'
      );
      await loadEngineeringData();
    } finally {
      setIsEngBusy(false);
    }
  };

  const handleAnalyzeProject = async (proj: ProjectRecord) => {
    setIsEngBusy(true);
    setEngStatus(null);
    try {
      const res = await explorerFetch(`/api/v1/projects/${proj.id}/analyze`, { method: 'POST' });
      const data = await res.json();
      if (data.success && data.report) {
        setActiveReport(data.report);
        setActivePrompt(null);
        setEngStatus(data.report.summary);
      } else {
        setEngStatus(data.error || 'Analysis failed');
      }
    } finally {
      setIsEngBusy(false);
    }
  };

  const handleGeneratePrompt = async (proj: ProjectRecord) => {
    setIsEngBusy(true);
    setEngStatus(null);
    try {
      const res = await explorerFetch(`/api/v1/projects/${proj.id}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saveToProject: true })
      });
      const data = await res.json();
      if (data.success && data.prompt) {
        setActivePrompt(data.prompt);
        if (data.report) setActiveReport(data.report);
        setEngStatus(
          data.prompt.savedPath
            ? `Fixing prompt saved to ${data.prompt.savedPath}`
            : 'Project-specific fixing prompt generated.'
        );
      } else {
        setEngStatus(data.error || 'Prompt generation failed');
      }
    } finally {
      setIsEngBusy(false);
    }
  };

  const handleRunProjectTests = async (proj: ProjectRecord) => {
    setIsEngBusy(true);
    setEngStatus(null);
    try {
      const res = await explorerFetch(`/api/v1/projects/${proj.id}/test`, { method: 'POST' });
      const data = await res.json();
      const r = data.result;
      setEngStatus(
        r?.ran
          ? `Tests (${r.command}): ${r.passed ? 'PASSED' : 'FAILED'}`
          : r?.output || 'No native test runner detected.'
      );
    } finally {
      setIsEngBusy(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshApps();
      await loadEngineeringData();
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

  const filteredProjects = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.rootPath.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.languages.some((l) => l.toLowerCase().includes(searchQuery.toLowerCase())) ||
      p.frameworks.some((f) => f.toLowerCase().includes(searchQuery.toLowerCase()))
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
              ? 'Structured, permission-aware representation of Cloud Web Apps, Universal Projects, and active processes.'
              : 'Structured, permission-aware representation of your Windows applications, Universal Projects, IDEs, and process graph.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full xl:w-auto shrink-0">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search apps, projects, processes..."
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
            <span>{executionMode === 'cloud_global' ? 'Rescan Cloud Apps' : 'Rescan Environment'}</span>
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
          onClick={() => setActiveTab('projects')}
          className={`min-h-[38px] px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-medium border-b-2 transition ${
            activeTab === 'projects'
              ? 'border-accent-cyan text-accent-cyan'
              : 'border-transparent text-gray-400 hover:text-gray-200'
          }`}
        >
          Universal Projects ({projects.length})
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

        {activeTab === 'projects' && (
          <div className="space-y-5">
            {/* Workspace Authorization & IDE Selector Bar */}
            <div className="glass-panel p-4 rounded-xl border border-cyan-500/25 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex-1 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newWorkspacePath}
                    onChange={(e) => setNewWorkspacePath(e.target.value)}
                    placeholder="Authorize workspace folder path (e.g. D:\Projects or /home/user/code)..."
                    className="flex-1 min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    disabled={isEngBusy || !newWorkspacePath.trim()}
                    onClick={() => void handleAddWorkspaceAndDiscover()}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Authorize &amp; Scan</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-gray-400 font-mono">IDE:</span>
                  <select
                    value={selectedIdeId}
                    onChange={(e) => setSelectedIdeId(e.target.value)}
                    className="min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="">Auto-Select Installed IDE ({ides.length})</option>
                    {ides.map((ide) => (
                      <option key={ide.id} value={ide.id}>
                        {ide.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {workspaces.length > 0 && (
                <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                  {workspaces.map((ws) => (
                    <span
                      key={ws.id}
                      className="px-2 py-1 rounded bg-surface border border-border text-emerald-300"
                    >
                      Authorized: {ws.path}
                    </span>
                  ))}
                </div>
              )}

              {engStatus && (
                <div className="text-xs text-cyan-200 bg-cyan-950/50 border border-cyan-500/30 rounded-lg px-3 py-2">
                  {engStatus}
                </div>
              )}
            </div>

            {/* Discovered Projects Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredProjects.map((proj) => (
                <div
                  key={proj.id}
                  className="glass-panel p-4 rounded-xl border border-border hover:border-cyan-400/50 transition space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-white flex items-center gap-1.5 truncate">
                        <FolderGit2 className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span className="truncate">{proj.name}</span>
                      </h4>
                      <p className="text-[11px] font-mono text-gray-400 truncate mt-0.5" title={proj.rootPath}>
                        {proj.rootPath}
                      </p>
                    </div>
                    {proj.hasGit && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 shrink-0">
                        {proj.gitBranch || 'git'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {proj.languages.map((lang) => (
                      <span
                        key={lang}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-200 border border-violet-500/30"
                      >
                        {lang}
                      </span>
                    ))}
                    {proj.frameworks.slice(0, 4).map((fw) => (
                      <span
                        key={fw}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-200 border border-cyan-500/25"
                      >
                        {fw}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/40 text-[11px]">
                    <button
                      type="button"
                      disabled={isEngBusy}
                      onClick={() => void handleOpenProjectInIde(proj)}
                      className="px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-cyan-600/25 border border-border text-gray-200 inline-flex items-center justify-center gap-1"
                    >
                      <Play className="w-3 h-3" />
                      <span>Open in IDE</span>
                    </button>
                    <button
                      type="button"
                      disabled={isEngBusy}
                      onClick={() => void handleAnalyzeProject(proj)}
                      className="px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-violet-600/25 border border-border text-gray-200 inline-flex items-center justify-center gap-1"
                    >
                      <Cpu className="w-3 h-3" />
                      <span>Analyze</span>
                    </button>
                    <button
                      type="button"
                      disabled={isEngBusy}
                      onClick={() => void handleGeneratePrompt(proj)}
                      className="px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-emerald-600/25 border border-border text-gray-200 inline-flex items-center justify-center gap-1"
                    >
                      <FileCode2 className="w-3 h-3" />
                      <span>Fix Prompt</span>
                    </button>
                    <button
                      type="button"
                      disabled={isEngBusy}
                      onClick={() => void handleRunProjectTests(proj)}
                      className="px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-amber-600/25 border border-border text-gray-200 inline-flex items-center justify-center gap-1"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>Run Tests</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Active Analysis Report & Fixing Prompt Preview */}
            {activeReport && (
              <div className="glass-panel p-4 rounded-xl border border-violet-500/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-white">
                    Analysis Report — {activeReport.projectName} ({activeReport.filesScanned} files scanned)
                  </h4>
                  <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                      Bugs: {activeReport.counts.bugs}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      Security: {activeReport.counts.securityRisks}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                      Warnings: {activeReport.counts.warnings}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-gray-300">{activeReport.summary}</p>
                {activeReport.findings.slice(0, 8).map((f) => (
                  <div key={f.id} className="p-2.5 rounded-lg bg-surface border border-border/70 text-[11px] space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-white">
                      {f.severity === 'security_risk' || f.severity === 'bug' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      )}
                      <span>[{f.severity.toUpperCase()}] {f.title}</span>
                      <span className="font-mono text-[10px] text-gray-400">
                        {f.filePath}{f.line ? `:${f.line}` : ''}
                      </span>
                    </div>
                    <p className="text-gray-400">{f.proposedFix}</p>
                  </div>
                ))}
              </div>
            )}

            {activePrompt && (
              <div className="glass-panel p-4 rounded-xl border border-emerald-500/30 space-y-2">
                <div className="text-xs font-semibold text-emerald-300">
                  Generated Fixing Prompt ({activePrompt.projectName})
                </div>
                <pre className="text-[11px] font-mono text-gray-200 whitespace-pre-wrap max-h-72 overflow-y-auto bg-background/80 p-3 rounded-lg border border-border">
                  {activePrompt.markdown}
                </pre>
              </div>
            )}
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
