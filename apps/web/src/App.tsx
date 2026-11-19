import React, { useState, useEffect } from 'react';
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

export const API_BASE =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' || window.location.port === '5173')
    ? 'http://localhost:4000'
    : '';

export const apiFetch = (url: string, init?: RequestInit) => {
  const target = url.startsWith('/') ? `${API_BASE}${url}` : url;
  return fetch(target, init);
};

export const App: React.FC = () => {
  const [currentSection, setCurrentSection] = useState<NavSection>('command_center');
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

  // 1. WebSocket Connection Setup
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimeout: any = null;

    const connectWs = () => {
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        // Connect directly to backend on port 4000 in dev mode or Electron file protocol
        const wsUrl =
          window.location.protocol === 'file:' || window.location.port === '5173'
            ? 'ws://localhost:4000/ws'
            : `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          console.log('[WebSocket] Connected to DeskPilot AI backend');
        };

        ws.onmessage = (event) => {
          try {
            const data: WsMessage = JSON.parse(event.data);
            handleWsMessage(data);
          } catch (err) {
            console.error('Error parsing WebSocket event:', err);
          }
        };

        ws.onclose = () => {
          reconnectTimeout = setTimeout(connectWs, 3000);
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        reconnectTimeout = setTimeout(connectWs, 3000);
      }
    };

    connectWs();
    return () => {
      clearTimeout(reconnectTimeout);
      ws?.close();
    };
  }, []);

  const handleWsMessage = (msg: WsMessage) => {
    if (msg.event === 'orb.state_changed') {
      setOrbState(msg.payload.orbState);
    } else if (msg.event.startsWith('mission.')) {
      fetchMissions();
    } else if (msg.event === 'audit.emitted') {
      fetchAuditLogs();
    }
  };

  // 2. Fetch Initial Data
  useEffect(() => {
    fetchMissions();
    fetchApps();
    fetchProcesses();
    fetchPermissions();
    fetchMemories();
    fetchAuditLogs();
  }, []);

  const fetchMissions = async () => {
    try {
      const res = await apiFetch('/api/v1/missions');
      const data = await res.json();
      if (data.success) {
        setMissions(data.missions);
        if (selectedMission) {
          const updated = data.missions.find((m: Mission) => m.id === selectedMission.id);
          if (updated) setSelectedMission(updated);
        }
      }
    } catch {}
  };

  const fetchApps = async () => {
    try {
      const res = await apiFetch('/api/v1/apps');
      const data = await res.json();
      if (data.success) setDiscoveredApps(data.apps);
    } catch {}
  };

  const fetchProcesses = async () => {
    try {
      const res = await apiFetch('/api/v1/apps/processes');
      const data = await res.json();
      if (data.success) setProcesses(data.processes);
    } catch {}
  };

  const fetchPermissions = async () => {
    try {
      const res = await apiFetch('/api/v1/permissions');
      const data = await res.json();
      if (data.success) {
        setIsEmergencyStopActive(data.emergencyStopActive);
        setEmergencyStopReason(data.emergencyStopReason);
        setPreAuthorizedScopes(data.preAuthorizedScopes);
      }
    } catch {}
  };

  const fetchMemories = async () => {
    try {
      const res = await apiFetch('/api/v1/memory');
      const data = await res.json();
      if (data.success) setMemories(data.memory);
    } catch {}
  };

  const fetchAuditLogs = async () => {
    try {
      const res = await apiFetch('/api/v1/audit');
      const data = await res.json();
      if (data.success) setAuditLogs(data.auditLogs);
    } catch {}
  };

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
      if (data.success) {
        setSelectedMission(data.mission);
        setCurrentSection('mission_control');
        fetchMissions();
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
      const data = await res.json();
      if (data.success) {
        setSelectedMission(data.mission);
        fetchMissions();
        fetchAuditLogs();
      }
    } catch {}
  };

  const handleRejectStep = async (missionId: string, stepId: string) => {
    try {
      const res = await apiFetch(`/api/v1/missions/${missionId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stepId, reason: 'Rejected by user via Mission Control' })
      });
      const data = await res.json();
      if (data.success) {
        setSelectedMission(data.mission);
        fetchMissions();
        fetchAuditLogs();
      }
    } catch {}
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

  return (
    <div className="flex h-screen w-screen bg-background text-gray-100 overflow-hidden font-sans">
      {/* Primary Sidebar */}
      <Sidebar
        currentSection={currentSection}
        onSelectSection={setCurrentSection}
        activeMissionCount={activeMissions.length}
        pendingApprovalCount={pendingApprovalsCount}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden">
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
        />

        <main className="flex-1 flex overflow-hidden">
          {currentSection === 'command_center' && (
            <CommandCenter
              orbState={orbState}
              recentMissions={missions}
              onSubmitPrompt={handleSubmitPrompt}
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
              onNavigateToMission={(missionId) => {
                fetchMissions();
                setSelectedMission(missions.find((m) => m.id === missionId) || null);
                setCurrentSection('mission_control');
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
