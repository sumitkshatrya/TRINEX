import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Sidebar, NavSection } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { CommandCenter } from './views/CommandCenter';
import { MissionControl } from './views/MissionControl';
import { DigitalWorldExplorer } from './views/DigitalWorldExplorer';
import { SkillForge } from './views/SkillForge';
import { PersonalBrain } from './views/PersonalBrain';
import { MissionHistory } from './views/MissionHistory';
import { ProofOfWork } from './views/ProofOfWork';
import { IntegrationsHub } from './views/IntegrationsHub';
import { Marketplace } from './views/Marketplace';
import { SecurityCenter } from './views/SecurityCenter';
import { Settings } from './views/Settings';
import { audioPlaybackManager } from './services/AudioPlaybackManager';
import { useGlobalVoiceAgent } from './hooks/useGlobalVoiceAgent';
import {
  Mission,
  DiscoveredApp,
  ProcessInfo,
  ContextNode,
  MemoryEntry,
  AuditLogEntry,
  OrbState,
  WsMessage
} from '@deskpilot/shared-types';

export function resolveApiBase(): string {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const queryApi = params.get('api')?.trim();
      if (queryApi && /^https?:\/\/.+/i.test(queryApi)) {
        const normalized = queryApi.replace(/\/+$/, '');
        try {
          window.localStorage?.setItem('trinex_api_base', normalized);
        } catch {}
        return normalized;
      }
    }
  } catch {}
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const custom = window.localStorage.getItem('trinex_api_base')?.trim();
      if (custom) return custom.replace(/\/+$/, '');
    }
  } catch {}
  try {
    const rawEnvBase =
      import.meta.env && import.meta.env.VITE_API_BASE ? import.meta.env.VITE_API_BASE : '';
    const envBase = String(rawEnvBase).trim();
    if (envBase && /^https?:\/\/.+/i.test(envBase)) {
      return envBase.replace(/\/+$/, '');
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

export function isRemoteStaticHostWithoutBackend(): boolean {
  if (resolveApiBase()) return false;
  if (typeof window === 'undefined') return false;
  return /\.(netlify\.app|netlify\.live)$/i.test(window.location.hostname);
}

export function notifyApiBaseChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('trinex:api-base-changed'));
  }
}

export const API_BASE = resolveApiBase();

export const apiFetch = (url: string, init?: RequestInit) => {
  const base = resolveApiBase();
  if (!base && isRemoteStaticHostWithoutBackend() && url.startsWith('/')) {
    return Promise.resolve(
      new Response(
        JSON.stringify({
          success: false,
          error: 'Backend API URL is not configured. Open Settings -> TRINEX API Server.'
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )
    );
  }
  const target = url.startsWith('/') ? `${base}${url}` : url;
  return fetch(target, init);
};

export const App: React.FC = () => {
  const [currentSection, setCurrentSection] = useState<NavSection>('command_center');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [missions, setMissions] = useState<Mission[]>([]);
  const [selectedMission, setSelectedMission] = useState<Mission | null>(null);
  const [discoveredApps, setDiscoveredApps] = useState<DiscoveredApp[]>([]);
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [contextNodes, setContextNodes] = useState<ContextNode[]>([]);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isEmergencyStopActive, setIsEmergencyStopActive] = useState(false);
  const [emergencyStopReason, setEmergencyStopReason] = useState<string | null>(null);
  const [preAuthorizedScopes, setPreAuthorizedScopes] = useState<string[]>([]);
  const [apiBase, setApiBase] = useState<string>(() => resolveApiBase());
  const selectedMissionIdRef = useRef<string | null>(null);
  selectedMissionIdRef.current = selectedMission?.id || null;

  useEffect(() => {
    const syncApiBase = () => {
      setApiBase(resolveApiBase());
    };
    window.addEventListener('trinex:api-base-changed', syncApiBase);
    window.addEventListener('storage', syncApiBase);
    return () => {
      window.removeEventListener('trinex:api-base-changed', syncApiBase);
      window.removeEventListener('storage', syncApiBase);
    };
  }, []);

  const fetchMissions = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/missions');
      const data = await res.json();
      if (data.success) {
        setMissions(data.missions);
        const currentId = selectedMissionIdRef.current;
        if (currentId) {
          const updated = data.missions.find((m: Mission) => m.id === currentId);
          setSelectedMission(updated || null);
        }
      }
    } catch {}
  }, []);

  const fetchResources = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/resources');
      const data = await res.json();
      if (data.success && Array.isArray(data.nodes)) {
        setContextNodes(data.nodes);
      }
    } catch {}
  }, []);

  const fetchApps = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/apps');
      const data = await res.json();
      if (data.success) {
        setDiscoveredApps(data.apps);
        void fetchResources();
      }
    } catch {}
  }, [fetchResources]);

  const fetchProcesses = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/apps/processes');
      const data = await res.json();
      if (data.success) setProcesses(data.processes);
    } catch {}
  }, []);

  const fetchPermissions = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/permissions');
      const data = await res.json();
      if (data.success) {
        setIsEmergencyStopActive(data.emergencyStopActive);
        setEmergencyStopReason(data.emergencyStopReason);
        setPreAuthorizedScopes(data.preAuthorizedScopes);
      }
    } catch {}
  }, []);

  const fetchMemories = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/memory');
      const data = await res.json();
      if (data.success) setMemories(data.memory);
    } catch {}
  }, []);

  const fetchAuditLogs = useCallback(async () => {
    try {
      const res = await apiFetch('/api/v1/audit');
      const data = await res.json();
      if (data.success) setAuditLogs(data.auditLogs);
    } catch {}
  }, []);

  const handleWsMessage = useCallback(
    (msg: WsMessage) => {
      if (msg.event === 'orb.state_changed') {
        setOrbState(msg.payload.orbState);
      } else if (msg.event.startsWith('mission.')) {
        void fetchMissions();
      } else if (msg.event === 'audit.emitted') {
        void fetchAuditLogs();
      } else if (msg.event === 'voice.config_updated' && msg.payload?.voiceConfig) {
        audioPlaybackManager.handleRemoteConfigUpdate(msg.payload.voiceConfig);
      } else if (msg.event === 'voice.playback_stopped') {
        const reason = msg.payload?.reason;
        const prevSessionId = msg.payload?.previousSessionId;
        const currentSessionId = audioPlaybackManager.getSnapshot().activeSessionId;
        const isExplicitStop =
          reason === 'stopped_via_api' ||
          reason === 'stopped_by_user' ||
          reason === 'muted';
        if (isExplicitStop || (prevSessionId && currentSessionId === prevSessionId)) {
          void audioPlaybackManager.stopAll('ws_remote_stop', { notifyBackend: false });
        }
      }
    },
    [fetchAuditLogs, fetchMissions]
  );

  const handleWsMessageRef = useRef(handleWsMessage);
  handleWsMessageRef.current = handleWsMessage;

  // 1. WebSocket Connection Setup
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connectWs = () => {
      if (disposed) return;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        // Connect directly to backend on port 4000 in dev mode, Electron file protocol, or configured remote endpoint
        const base = apiBase || resolveApiBase();
        if (!base && isRemoteStaticHostWithoutBackend()) {
          console.info(
            '[WebSocket] Hosted UI mode: configure Backend API Base URL in Settings (or open with ?api=https://your-backend) to connect live WebSocket.'
          );
          return;
        }
        const wsUrl = base
          ? `${base.replace(/^http/, 'ws')}/ws`
          : `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          console.log('[WebSocket] Connected to TRINEX AI backend');
        };

        ws.onmessage = (event) => {
          try {
            const data: WsMessage = JSON.parse(event.data);
            handleWsMessageRef.current(data);
          } catch (err) {
            console.error('Error parsing WebSocket event:', err);
          }
        };

        ws.onclose = () => {
          if (!disposed) {
            reconnectTimeout = setTimeout(connectWs, 3000);
          }
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        if (!disposed) {
          reconnectTimeout = setTimeout(connectWs, 3000);
        }
      }
    };

    connectWs();
    return () => {
      disposed = true;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      ws?.close();
    };
  }, [apiBase]);

  // 2. Fetch Initial Data
  useEffect(() => {
    void fetchMissions();
    void fetchApps();
    void fetchProcesses();
    void fetchPermissions();
    void fetchMemories();
    void fetchAuditLogs();
    void fetchResources();

    const handleBeforeUnload = () => {
      audioPlaybackManager.dispose();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [apiBase, fetchApps, fetchAuditLogs, fetchMemories, fetchMissions, fetchPermissions, fetchProcesses, fetchResources]);

  // 3. User Actions Handlers
  const handleSubmitPrompt = async (prompt: string) => {
    setOrbState('planning');
    try {
      const res = await apiFetch('/api/v1/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, autoStart: true })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSelectedMission(data.mission);
        setCurrentSection('mission_control');
        fetchMissions();
      } else {
        setOrbState('failed');
      }
    } catch (err) {
      console.error(err);
      setOrbState('failed');
    }
  };

  const handleDirectLaunchApp = async (appName: string) => {
    setOrbState('executing');
    try {
      const res = await apiFetch('/api/v1/apps/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appNameOrPath: appName })
      });
      const data = await res.json();
      if (data.success) {
        setOrbState('completed');
        fetchProcesses();
        fetchAuditLogs();
        setTimeout(() => setOrbState('idle'), 3000);
      } else {
        setOrbState('failed');
      }
    } catch {
      setOrbState('failed');
    }
  };

  const handleEmergencyStopToggle = async () => {
    if (!isEmergencyStopActive) {
      void audioPlaybackManager.stopAll('emergency_stop');
    }
    try {
      const endpoint = isEmergencyStopActive
        ? '/api/v1/permissions/emergency-stop/reset'
        : '/api/v1/permissions/emergency-stop';
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Triggered from web console' })
      });
      const data = await res.json();
      if (data.success) {
        setIsEmergencyStopActive(data.emergencyStopActive);
        fetchPermissions();
        fetchAuditLogs();
        fetchMissions();
      }
    } catch {}
  };

  const handleToggleScope = async (scope: string, enabled: boolean) => {
    try {
      const res = await apiFetch('/api/v1/permissions/pre-authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope, enabled })
      });
      const data = await res.json();
      if (data.success) {
        setPreAuthorizedScopes(data.preAuthorizedScopes);
        fetchAuditLogs();
      }
    } catch {}
  };

  const handleApproveStep = async (missionId: string, stepId: string) => {
    try {
      const res = await apiFetch(`/api/v1/missions/${missionId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stepId })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSelectedMission(data.mission);
        fetchMissions();
        fetchAuditLogs();
      } else {
        if (res.status === 404 && selectedMissionIdRef.current === missionId) {
          setSelectedMission(null);
        }
        fetchMissions();
        fetchAuditLogs();
      }
    } catch {
      fetchMissions();
    }
  };

  const handleRejectStep = async (missionId: string, stepId: string) => {
    try {
      const res = await apiFetch(`/api/v1/missions/${missionId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stepId, reason: 'Rejected by user via Mission Control' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSelectedMission(data.mission);
        fetchMissions();
        fetchAuditLogs();
      } else {
        if (res.status === 404 && selectedMissionIdRef.current === missionId) {
          setSelectedMission(null);
        }
        fetchMissions();
        fetchAuditLogs();
      }
    } catch {
      fetchMissions();
    }
  };

  const handleCancelMission = async (id: string) => {
    try {
      const res = await apiFetch(`/api/v1/missions/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'User requested cancellation' })
      });
      const data = await res.json();
      if (data.success) {
        setSelectedMission(data.mission);
        fetchMissions();
        fetchAuditLogs();
      }
    } catch {}
  };

  const handleRunMission = async (id: string) => {
    try {
      const res = await apiFetch(`/api/v1/missions/${id}/run`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setSelectedMission(data.mission);
        fetchMissions();
      }
    } catch {}
  };

  const handleDeleteMission = async (id: string) => {
    try {
      const res = await apiFetch(`/api/v1/missions/${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data.success) {
        if (selectedMission?.id === id) {
          setSelectedMission(null);
        }
        fetchMissions();
        fetchAuditLogs();
      }
    } catch (err) {
      console.error('Failed to delete mission:', err);
    }
  };

  const handleClearAllMissions = async () => {
    try {
      const res = await apiFetch('/api/v1/missions', {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data.success) {
        setSelectedMission(null);
        fetchMissions();
        fetchAuditLogs();
      }
    } catch (err) {
      console.error('Failed to clear missions:', err);
    }
  };

  const handleAddMemory = async (category: string, key: string, content: string) => {
    try {
      const res = await apiFetch('/api/v1/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, key, content })
      });
      const data = await res.json();
      if (data.success) fetchMemories();
    } catch {}
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      const res = await apiFetch(`/api/v1/memory/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) fetchMemories();
    } catch {}
  };

  const activeMissions = missions.filter(
    (m) => m.status === 'executing' || m.status === 'planning' || m.status === 'awaiting_approval'
  );

  const pendingApprovalsCount = missions.filter((m) => m.status === 'awaiting_approval').length;

  const voiceAgent = useGlobalVoiceAgent(
    {
      onNavigateSection: (section) => setCurrentSection(section),
      onSubmitPrompt: handleSubmitPrompt,
      onEmergencyStop: async (activate) => {
        if (activate) {
          void audioPlaybackManager.stopAll('emergency_stop');
        }
        const endpoint = activate
          ? '/api/v1/permissions/emergency-stop'
          : '/api/v1/permissions/emergency-stop/reset';
        const res = await apiFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'Triggered via voice command' })
        });
        const data = await res.json();
        if (data.success) {
          setIsEmergencyStopActive(data.emergencyStopActive);
          fetchPermissions();
          fetchAuditLogs();
          fetchMissions();
        }
      },
      onRefreshApps: fetchApps,
      onClearAllMissions: handleClearAllMissions,
      onDeleteLatestMission: async () => {
        if (missions.length > 0) {
          await handleDeleteMission(missions[0]!.id);
        }
      },
      onApprovePendingStep: async () => {
        const pendingMission = missions.find((m) => m.status === 'awaiting_approval');
        const pendingStep = pendingMission?.steps.find((s) => s.status === 'awaiting_approval');
        if (!pendingMission || !pendingStep) return false;
        await handleApproveStep(pendingMission.id, pendingStep.id);
        return true;
      },
      onRejectPendingStep: async () => {
        const pendingMission = missions.find((m) => m.status === 'awaiting_approval');
        const pendingStep = pendingMission?.steps.find((s) => s.status === 'awaiting_approval');
        if (!pendingMission || !pendingStep) return false;
        await handleRejectStep(pendingMission.id, pendingStep.id);
        return true;
      },
      onRunLatestMission: async () => {
        const target = selectedMission || missions[0];
        if (!target) return false;
        await handleRunMission(target.id);
        return true;
      },
      onAddMemory: async (content) => {
        await handleAddMemory('user_instruction', 'voice_note', content);
      }
    },
    apiBase
  );

  return (
    <div className="flex h-dvh w-full max-w-full bg-background text-gray-100 overflow-hidden font-sans">
      {/* Primary Sidebar (Persistent on Desktop, Drawer on Mobile/Tablet) */}
      <Sidebar
        currentSection={currentSection}
        onSelectSection={setCurrentSection}
        activeMissionCount={activeMissions.length}
        pendingApprovalCount={pendingApprovalsCount}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <TopHeader
          title={
            currentSection === 'command_center'
              ? 'Command Center'
              : currentSection === 'mission_control'
              ? 'Mission Control'
              : currentSection === 'digital_explorer'
              ? 'Digital World Explorer'
              : currentSection === 'skill_forge'
              ? 'Skill Forge'
              : currentSection === 'personal_brain'
              ? 'Personal Brain'
              : currentSection === 'mission_history'
              ? 'Mission History'
              : currentSection === 'proof_of_work'
              ? 'Proof of Work'
              : currentSection === 'integrations'
              ? 'Integrations Hub'
              : currentSection === 'marketplace'
              ? 'Skill Marketplace'
              : currentSection === 'security_center'
              ? 'Security Center'
              : 'Settings'
          }
          orbState={orbState}
          isEmergencyStopActive={isEmergencyStopActive}
          onEmergencyStopToggle={handleEmergencyStopToggle}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          voiceAgent={voiceAgent}
        />

        <main className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          {currentSection === 'command_center' && (
            <CommandCenter
              orbState={orbState}
              recentMissions={missions}
              voiceAgent={voiceAgent}
              onDirectLaunchApp={handleDirectLaunchApp}
              onSelectMission={(m) => {
                setSelectedMission(m);
                setCurrentSection('mission_control');
              }}
              onDeleteMission={handleDeleteMission}
            />
          )}

          {currentSection === 'mission_control' && (
            <MissionControl
              missions={missions}
              selectedMission={selectedMission}
              onSelectMission={setSelectedMission}
              onRunMission={handleRunMission}
              onCancelMission={handleCancelMission}
              onDeleteMission={handleDeleteMission}
              onClearAllMissions={handleClearAllMissions}
              onApproveStep={handleApproveStep}
              onRejectStep={handleRejectStep}
            />
          )}

          {currentSection === 'digital_explorer' && (
            <DigitalWorldExplorer
              discoveredApps={discoveredApps}
              processes={processes}
              contextNodes={contextNodes}
              onRefreshApps={fetchApps}
              onLaunchApp={handleDirectLaunchApp}
            />
          )}

          {currentSection === 'skill_forge' && (
            <SkillForge
              onNavigateToMission={async (missionId) => {
                selectedMissionIdRef.current = missionId;
                setCurrentSection('mission_control');
                try {
                  const res = await apiFetch(`/api/v1/missions/${missionId}`);
                  const data = await res.json();
                  if (data.success && data.mission) {
                    setSelectedMission(data.mission);
                  }
                } catch {}
                void fetchMissions();
              }}
            />
          )}

          {currentSection === 'personal_brain' && (
            <PersonalBrain
              memories={memories}
              onAddMemory={handleAddMemory}
              onDeleteMemory={handleDeleteMemory}
            />
          )}

          {currentSection === 'mission_history' && (
            <MissionHistory
              missions={missions}
              onSelectMission={(m) => {
                setSelectedMission(m);
                setCurrentSection('mission_control');
              }}
              onReplayMission={handleRunMission}
              onDeleteMission={handleDeleteMission}
              onClearAllMissions={handleClearAllMissions}
            />
          )}

          {currentSection === 'proof_of_work' && <ProofOfWork missions={missions} />}

          {currentSection === 'integrations' && <IntegrationsHub />}

          {currentSection === 'marketplace' && <Marketplace />}

          {currentSection === 'security_center' && (
            <SecurityCenter
              isEmergencyStopActive={isEmergencyStopActive}
              emergencyStopReason={emergencyStopReason}
              onEmergencyStopToggle={handleEmergencyStopToggle}
              preAuthorizedScopes={preAuthorizedScopes}
              onToggleScope={handleToggleScope}
              auditLogs={auditLogs}
            />
          )}

          {currentSection === 'settings' && <Settings />}
        </main>
      </div>
    </div>
  );
};
