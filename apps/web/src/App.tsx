import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { Sidebar, NavSection } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { CommandCenter } from './views/CommandCenter';

const MissionControl = lazy(() =>
  import('./views/MissionControl').then((m) => ({ default: m.MissionControl }))
);
const DigitalWorldExplorer = lazy(() =>
  import('./views/DigitalWorldExplorer').then((m) => ({ default: m.DigitalWorldExplorer }))
);
const SkillForge = lazy(() =>
  import('./views/SkillForge').then((m) => ({ default: m.SkillForge }))
);
const PersonalBrain = lazy(() =>
  import('./views/PersonalBrain').then((m) => ({ default: m.PersonalBrain }))
);
const MissionHistory = lazy(() =>
  import('./views/MissionHistory').then((m) => ({ default: m.MissionHistory }))
);
const ProofOfWork = lazy(() =>
  import('./views/ProofOfWork').then((m) => ({ default: m.ProofOfWork }))
);
const IntegrationsHub = lazy(() =>
  import('./views/IntegrationsHub').then((m) => ({ default: m.IntegrationsHub }))
);
const Marketplace = lazy(() =>
  import('./views/Marketplace').then((m) => ({ default: m.Marketplace }))
);
const SecurityCenter = lazy(() =>
  import('./views/SecurityCenter').then((m) => ({ default: m.SecurityCenter }))
);
const Settings = lazy(() =>
  import('./views/Settings').then((m) => ({ default: m.Settings }))
);
import { audioPlaybackManager } from './services/AudioPlaybackManager';
import { useGlobalVoiceAgent } from './hooks/useGlobalVoiceAgent';
import { resolveClientLaunchUrls } from '@deskpilot/voice-engine';
import {
  Mission,
  DiscoveredApp,
  ProcessInfo,
  ContextNode,
  MemoryEntry,
  AuditLogEntry,
  OrbState,
  WsMessage,
  CommandExecutionResult,
  CommandSource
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

export function getStoredApiToken(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('trinex_api_token')?.trim() || '';
    }
  } catch {}
  return '';
}

export const apiFetch = (url: string, init: RequestInit = {}) => {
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
  const token = getStoredApiToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(target, { ...init, headers });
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
  const [backendStatus, setBackendStatus] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [executionMode, setExecutionMode] = useState<'local_desktop' | 'cloud_global'>('local_desktop');
  const [registeredToolsCount, setRegisteredToolsCount] = useState<number>(0);
  const [pendingClientUrls, setPendingClientUrls] = useState<string[]>([]);
  const [isVoiceStudioOpen, setIsVoiceStudioOpen] = useState(false);
  const [zeroClickRedirect, setZeroClickRedirectState] = useState<boolean>(() => {
    try {
      const saved = window.localStorage?.getItem('trinex_zero_click_redirect');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [pendingRedirectUrl, setPendingRedirectUrl] = useState<string | null>(null);
  const selectedMissionIdRef = useRef<string | null>(null);
  selectedMissionIdRef.current = selectedMission?.id || null;
  const activeSessionMissionIdsRef = useRef<Set<string>>(new Set());
  const handledClientActionKeysRef = useRef<Set<string>>(new Set());
  const recentlyOpenedUrlsRef = useRef<Map<string, number>>(new Map());
  const pendingClientUrlsRef = useRef<string[]>([]);
  pendingClientUrlsRef.current = pendingClientUrls;
  const missionsRef = useRef<Mission[]>([]);
  missionsRef.current = missions;
  const zeroClickRedirectRef = useRef<boolean>(zeroClickRedirect);
  zeroClickRedirectRef.current = zeroClickRedirect;
  const pendingRedirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRedirectUrlRef = useRef<string | null>(null);

  const setZeroClickRedirect = useCallback((enabled: boolean) => {
    zeroClickRedirectRef.current = enabled;
    setZeroClickRedirectState(enabled);
    try {
      window.localStorage?.setItem('trinex_zero_click_redirect', String(enabled));
    } catch {}
    if (!enabled && pendingRedirectTimerRef.current) {
      clearTimeout(pendingRedirectTimerRef.current);
      pendingRedirectTimerRef.current = null;
      pendingRedirectUrlRef.current = null;
      setPendingRedirectUrl(null);
    }
  }, []);

  const cancelPendingRedirect = useCallback(() => {
    if (pendingRedirectTimerRef.current) {
      clearTimeout(pendingRedirectTimerRef.current);
      pendingRedirectTimerRef.current = null;
    }
    pendingRedirectUrlRef.current = null;
    setPendingRedirectUrl(null);
  }, []);

  const scheduleZeroClickRedirect = useCallback((url: string) => {
    if (!zeroClickRedirectRef.current) return;
    if (pendingRedirectUrlRef.current === url && pendingRedirectTimerRef.current) return;
    if (pendingRedirectTimerRef.current) {
      clearTimeout(pendingRedirectTimerRef.current);
      pendingRedirectTimerRef.current = null;
    }
    pendingRedirectUrlRef.current = url;
    setPendingRedirectUrl(url);
    pendingRedirectTimerRef.current = setTimeout(() => {
      pendingRedirectTimerRef.current = null;
      pendingRedirectUrlRef.current = null;
      setPendingRedirectUrl(null);
      setPendingClientUrls((prev) => prev.filter((u) => u !== url));
      try {
        window.location.assign(url);
      } catch {}
    }, 500);
  }, []);

  useEffect(() => {
    return () => {
      if (pendingRedirectTimerRef.current) {
        clearTimeout(pendingRedirectTimerRef.current);
        pendingRedirectTimerRef.current = null;
      }
    };
  }, []);

  const executeClientAction = useCallback(
    (
      action: { type?: string; url?: string } | undefined,
      dedupKey: string
    ): { opened: boolean; popupBlocked: boolean; via?: 'electron_native' | 'window_open' } => {
      if (!action || action.type !== 'open_url' || !action.url) {
        return { opened: false, popupBlocked: false };
      }
      if (!/^https?:\/\//i.test(action.url)) {
        return { opened: false, popupBlocked: false };
      }
      if (handledClientActionKeysRef.current.has(dedupKey)) {
        return { opened: true, popupBlocked: false };
      }
      handledClientActionKeysRef.current.add(dedupKey);

      const lastOpenedAt = recentlyOpenedUrlsRef.current.get(action.url) || 0;
      if (Date.now() - lastOpenedAt < 4000) {
        return { opened: true, popupBlocked: false };
      }

      const nativeBridge = (window as any).trinexNative;
      if (nativeBridge && typeof nativeBridge.openExternal === 'function') {
        recentlyOpenedUrlsRef.current.set(action.url, Date.now());
        nativeBridge.openExternal(action.url);
        return { opened: true, popupBlocked: false, via: 'electron_native' };
      }

      try {
        // Omit 'noopener' in windowFeatures so browsers return the Window reference (otherwise spec forces null)
        const opened = window.open(action.url, '_blank');
        if (opened) {
          try {
            opened.opener = null;
          } catch {}
          recentlyOpenedUrlsRef.current.set(action.url, Date.now());
          setPendingClientUrls((prev) => prev.filter((u) => u !== action.url));
          return { opened: true, popupBlocked: false, via: 'window_open' };
        }
        setPendingClientUrls((prev) => (prev.includes(action.url!) ? prev : [...prev, action.url!]));
        scheduleZeroClickRedirect(action.url);
        return { opened: false, popupBlocked: true, via: 'window_open' };
      } catch {
        setPendingClientUrls((prev) => (prev.includes(action.url!) ? prev : [...prev, action.url!]));
        scheduleZeroClickRedirect(action.url);
        return { opened: false, popupBlocked: true, via: 'window_open' };
      }
    },
    [scheduleZeroClickRedirect]
  );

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
        for (const m of data.missions as Mission[]) {
          if (!activeSessionMissionIdsRef.current.has(m.id)) continue;
          for (const step of m.steps || []) {
            const out: any = step.result?.output;
            const action = out?.clientAction || out?.data?.clientAction;
            if (action?.type === 'open_url' && action?.url) {
              executeClientAction(action, `${m.id}:${step.id}`);
            }
          }
        }
        const currentId = selectedMissionIdRef.current;
        if (currentId) {
          const updated = data.missions.find((m: Mission) => m.id === currentId);
          setSelectedMission(updated || null);
        }
      }
    } catch {}
  }, [executeClientAction]);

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
      } else if (msg.event === 'client.action' && msg.payload?.clientAction) {
        const key = `${msg.payload.missionId || 'ws'}:${msg.payload.stepId || 'step'}`;
        executeClientAction(msg.payload.clientAction, key);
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
    [executeClientAction, fetchAuditLogs, fetchMissions]
  );

  const handleWsMessageRef = useRef(handleWsMessage);
  handleWsMessageRef.current = handleWsMessage;

  // 1. WebSocket Connection Setup with exponential backoff + online/visibility recovery
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let attempt = 0;

    const scheduleReconnect = () => {
      if (disposed || reconnectTimeout) return;
      const delayMs = Math.min(15000, Math.round(1500 * Math.pow(1.6, attempt)));
      attempt = Math.min(attempt + 1, 6);
      reconnectTimeout = setTimeout(() => {
        reconnectTimeout = null;
        connectWs();
      }, delayMs);
    };

    const connectWs = () => {
      if (disposed) return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const base = apiBase || resolveApiBase();
        if (!base && isRemoteStaticHostWithoutBackend()) {
          return;
        }
        const rawWsUrl = base
          ? `${base.replace(/^http/, 'ws')}/ws`
          : `${protocol}//${window.location.host}/ws`;
        const token = getStoredApiToken();
        const wsUrl = token
          ? `${rawWsUrl}${rawWsUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
          : rawWsUrl;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          attempt = 0;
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
          ws = null;
          scheduleReconnect();
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        scheduleReconnect();
      }
    };

    const onNetworkOrVisibility = () => {
      if (document.visibilityState === 'visible' && (!ws || ws.readyState === WebSocket.CLOSED)) {
        attempt = 0;
        connectWs();
      }
    };

    connectWs();
    window.addEventListener('online', onNetworkOrVisibility);
    document.addEventListener('visibilitychange', onNetworkOrVisibility);
    return () => {
      disposed = true;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      window.removeEventListener('online', onNetworkOrVisibility);
      document.removeEventListener('visibilitychange', onNetworkOrVisibility);
      ws?.close();
    };
  }, [apiBase]);

  // 2. Fetch Initial Data + Health Probe (handles Render cold-start wakeups gracefully)
  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const loadAllData = async () => {
      try {
        const res = await apiFetch('/api/v1/health');
        if (!cancelled && res.ok) {
          const health = await res.json();
          setBackendStatus('online');
          setRegisteredToolsCount(Number(health.registeredToolsCount) || 0);
          setExecutionMode(
            health.executionMode === 'cloud_global' || health.platform !== 'win32'
              ? 'cloud_global'
              : 'local_desktop'
          );
          void audioPlaybackManager.loadConfig();
          void fetchMissions();
          void fetchApps();
          void fetchProcesses();
          void fetchPermissions();
          void fetchMemories();
          void fetchAuditLogs();
          return;
        }
      } catch {}

      if (!cancelled) {
        setBackendStatus((prev) => (prev === 'online' ? 'offline' : 'connecting'));
        retryTimer = setTimeout(() => {
          void loadAllData();
        }, 4000);
      }
    };

    setBackendStatus('connecting');
    void loadAllData();

    const handleBeforeUnload = () => {
      audioPlaybackManager.dispose();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [apiBase, fetchApps, fetchAuditLogs, fetchMemories, fetchMissions, fetchPermissions, fetchProcesses, fetchResources]);

  // 3. Unified Command Execution Pipeline (Execute button, Voice, Keyboard, UI Actions)
  const handleSubmitPrompt = async (
    prompt: string,
    options?: { fromVoice?: boolean; source?: CommandSource }
  ): Promise<CommandExecutionResult | null> => {
    const source: CommandSource =
      options?.source || (options?.fromVoice ? 'voice' : 'execute_button');

    // Preserve trusted user-gesture context for mouse/keyboard browser navigation in cloud mode
    // ONLY when permissions are active and emergency stop is NOT tripped.
    const clientHandledActions: Array<{
      url: string;
      opened: boolean;
      popupBlocked?: boolean;
      via?: 'electron_native' | 'window_open';
    }> = [];

    const hasNavPermission =
      !isEmergencyStopActive &&
      (preAuthorizedScopes.includes('browser:navigate') ||
        preAuthorizedScopes.includes('apps:launch'));

    const hasActiveGesture =
      source !== 'voice' ||
      (typeof navigator !== 'undefined' && Boolean((navigator as any).userActivation?.isActive));

    if (executionMode === 'cloud_global' && hasActiveGesture && hasNavPermission) {
      const syncUrls = resolveClientLaunchUrls(prompt);
      for (const url of syncUrls) {
        const outcome = executeClientAction({ type: 'open_url', url }, `sync_${url}_${Date.now()}`);
        clientHandledActions.push({
          url,
          opened: outcome.opened,
          popupBlocked: outcome.popupBlocked,
          via: outcome.via
        });
      }
    }

    setOrbState('planning');
    try {
      const res = await apiFetch('/api/v1/commands/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: prompt,
          source,
          clientHandledActions
        })
      });
      const data = await res.json();
      const cmd: CommandExecutionResult | null = data.command || null;

      if (data.mission) {
        if (data.mission.id) {
          activeSessionMissionIdsRef.current.add(data.mission.id);
        }
        setSelectedMission(data.mission);
      }

      if (cmd?.clientActions?.length) {
        for (const act of cmd.clientActions) {
          if (act.type === 'navigate_section' && act.section) {
            setCurrentSection(act.section as NavSection);
          } else if (act.type === 'open_url' && act.url) {
            const outcome = executeClientAction(
              { type: 'open_url', url: act.url },
              `cmd_${cmd.commandId}_${act.url}`
            );
            const willAutoRedirect = outcome.popupBlocked && zeroClickRedirectRef.current;
            // Report client outcome back to orchestrator so verification evidence is truthful
            const verifyRes = await apiFetch(`/api/v1/commands/${cmd.commandId}/verify-client`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              keepalive: true,
              body: JSON.stringify({
                url: act.url,
                opened: outcome.opened || willAutoRedirect,
                popupBlocked: willAutoRedirect ? false : outcome.popupBlocked
              })
            });
            if (verifyRes.ok) {
              const verifiedData = await verifyRes.json();
              if (verifiedData.command) {
                Object.assign(cmd, verifiedData.command);
              }
            }
          }
        }
      }

      if (res.ok && data.success) {
        if (cmd?.intent !== 'browser_navigation' && cmd?.intent !== 'voice_conversation' && data.mission) {
          setCurrentSection('mission_control');
        }
        setOrbState(cmd?.status === 'awaiting_approval' ? 'awaiting_approval' : 'completed');
        void fetchMissions();
        void fetchAuditLogs();
        setTimeout(() => void fetchMissions(), 800);
        setTimeout(() => setOrbState('idle'), 2500);
      } else {
        setOrbState('failed');
        void fetchMissions();
        void fetchAuditLogs();
      }
      return cmd;
    } catch (err) {
      console.error(err);
      setOrbState('failed');
      return null;
    }
  };

  const handleDirectLaunchApp = async (appName: string) => {
    if (executionMode === 'cloud_global') {
      const directUrls = /^https?:\/\//i.test(appName.trim())
        ? [appName.trim()]
        : resolveClientLaunchUrls(appName);
      for (const url of directUrls) {
        executeClientAction({ type: 'open_url', url }, `direct_${url}_${Date.now()}`);
      }
    }
    setOrbState('executing');
    try {
      const res = await apiFetch('/api/v1/apps/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appNameOrPath: appName })
      });
      const data = await res.json();
      if (data.success) {
        const action = data.output?.clientAction || data.output?.data?.clientAction;
        if (action) {
          executeClientAction(action, `launch_${Date.now()}`);
        }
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
    activeSessionMissionIdsRef.current.add(id);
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
        const pendingMission = missionsRef.current.find((m) => m.status === 'awaiting_approval');
        const pendingStep = pendingMission?.steps.find((s) => s.status === 'awaiting_approval');
        if (!pendingMission || !pendingStep) return false;
        await handleApproveStep(pendingMission.id, pendingStep.id);
        return true;
      },
      onRejectPendingStep: async () => {
        const pendingMission = missionsRef.current.find((m) => m.status === 'awaiting_approval');
        const pendingStep = pendingMission?.steps.find((s) => s.status === 'awaiting_approval');
        if (!pendingMission || !pendingStep) return false;
        await handleRejectStep(pendingMission.id, pendingStep.id);
        return true;
      },
      onRunLatestMission: async () => {
        const target = selectedMission || missionsRef.current[0];
        if (!target) return false;
        await handleRunMission(target.id);
        return true;
      },
      onCancelActiveMission: async () => {
        const active = missionsRef.current.find(
          (m) => m.status === 'executing' || m.status === 'planning' || m.status === 'awaiting_approval'
        );
        if (!active) return false;
        await handleCancelMission(active.id);
        return true;
      },
      onToggleVoiceStudio: (open) => {
        setIsVoiceStudioOpen(open);
      },
      onOpenPendingUrl: () => {
        const url = pendingRedirectUrlRef.current || pendingClientUrlsRef.current[0];
        if (!url) return false;
        cancelPendingRedirect();
        setPendingClientUrls((prev) => prev.filter((u) => u !== url));
        try {
          window.location.assign(url);
          return true;
        } catch {
          return false;
        }
      },
      onDismissPendingUrl: () => {
        cancelPendingRedirect();
        setPendingClientUrls([]);
      },
      onSetZeroClickRedirect: (enabled) => {
        setZeroClickRedirect(enabled);
      },
      hasPendingApproval: () =>
        missionsRef.current.some((m) => m.status === 'awaiting_approval'),
      hasPendingPopup: () =>
        Boolean(pendingRedirectUrlRef.current) || pendingClientUrlsRef.current.length > 0,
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
          executionMode={executionMode}
          backendStatus={backendStatus}
        />

        {(pendingClientUrls.length > 0 || pendingRedirectUrl) && (
          <div className="px-4 py-2 bg-cyan-950/70 border-b border-cyan-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-cyan-100 shrink-0">
            <span className="break-words">
              {pendingRedirectUrl
                ? `Popup blocked by browser — opening ${pendingRedirectUrl.replace(/^https?:\/\//i, '')} in this tab now (say "cancel" to stay).`
                : 'Popup blocked by browser. Say "open here" / "yahi kholo" to launch by voice, or allow Pop-ups in browser site settings for hands-free tabs.'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {pendingClientUrls.map((url) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => {
                    cancelPendingRedirect();
                    window.open(url, '_blank', 'noopener,noreferrer');
                    setPendingClientUrls((prev) => prev.filter((u) => u !== url));
                  }}
                  className="px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 font-mono text-[11px]"
                >
                  Open {url.replace(/^https?:\/\//i, '')}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setZeroClickRedirect(!zeroClickRedirect)}
                className={`px-2 py-1 rounded border text-[11px] font-mono ${
                  zeroClickRedirect
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-surface border-border text-gray-300'
                }`}
                title="Automatically open blocked popups in current tab without clicking"
              >
                Zero-Click Auto-Redirect: {zeroClickRedirect ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelPendingRedirect();
                  setPendingClientUrls([]);
                }}
                className="px-2 py-1 text-gray-400 hover:text-white text-[11px]"
              >
                Cancel / Dismiss
              </button>
            </div>
          </div>
        )}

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
              onNavigateSection={setCurrentSection}
              isVoiceStudioOpen={isVoiceStudioOpen}
              onVoiceStudioOpenChange={setIsVoiceStudioOpen}
              backendStatus={backendStatus}
              executionMode={executionMode}
              registeredToolsCount={registeredToolsCount}
              discoveredAppsCount={discoveredApps.length}
              isEmergencyStopActive={isEmergencyStopActive}
            />
          )}

          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-xs text-gray-400">
                Loading workspace view...
              </div>
            }
          >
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
              executionMode={executionMode}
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
          </Suspense>
        </main>
      </div>
    </div>
  );
};
