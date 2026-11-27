import React, { useState, useEffect } from 'react';
import {
  Cpu,
  Plus,
  Play,
  Layers,
  Lock,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles
} from 'lucide-react';
import { SkillDefinition } from '@deskpilot/shared-types';
import { apiFetch } from '../App';

interface SkillForgeProps {
  onNavigateToMission?: (missionId: string) => void;
}

export const SkillForge: React.FC<SkillForgeProps> = ({ onNavigateToMission }) => {
  const [skills, setSkills] = useState<SkillDefinition[]>([]);
  const [selectedSkill, setSelectedSkill] = useState<SkillDefinition | null>(null);
  const [naturalLanguageInput, setNaturalLanguageInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const navTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const loadSkills = async () => {
    try {
      setIsLoading(true);
      const res = await apiFetch('/api/v1/skills');
      if (res.ok) {
        const data = await res.json();
        if (data.skills && Array.isArray(data.skills)) {
          setSkills(data.skills);
          if (!selectedSkill && data.skills.length > 0) {
            setSelectedSkill(data.skills[0]);
          } else if (selectedSkill) {
            const updated = data.skills.find((s: SkillDefinition) => s.id === selectedSkill.id);
            if (updated) setSelectedSkill(updated);
          }
        }
      }
    } catch (err: any) {
      console.error('[SkillForge] Error loading skills:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSkills();
  }, []);

  const handleGenerateSkill = async () => {
    const raw = naturalLanguageInput.trim();
    if (!raw) return;

    setIsGenerating(true);
    setErrorMessage(null);
    setRunMessage(null);

    const lower = raw.toLowerCase();
    const isDev =
      lower.includes('code') ||
      lower.includes('project') ||
      lower.includes('secret') ||
      lower.includes('git');
    const isWeb =
      lower.includes('browser') ||
      lower.includes('youtube') ||
      lower.includes('chrome') ||
      lower.includes('search');

    const skillId = `skill_${Date.now()}`;
    const name = raw.length > 36 ? `${raw.slice(0, 36)}...` : raw;

    let derivedSteps: Array<{
      id: string;
      name: string;
      toolId: string;
      parameterTemplate: Record<string, any>;
      description: string;
    }> = [
      {
        id: 's1',
        name: 'Discover Environment',
        toolId: 'windows.discover_apps',
        parameterTemplate: { forceRefresh: false },
        description: 'Scan Windows Start Menu, Registry, and PATH entries'
      }
    ];

    let permissions = ['apps:discover'];
    let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';

    if (isDev) {
      derivedSteps = [
        {
          id: 's1',
          name: 'Inspect Workspace',
          toolId: 'developer.inspect_project',
          parameterTemplate: { projectPath: '.' },
          description: 'Inspect current project dependencies and git status'
        },
        {
          id: 's2',
          name: 'Open in VS Code',
          toolId: 'windows.launch_app',
          parameterTemplate: { appNameOrPath: 'code', args: ['.'] },
          description: 'Launch Visual Studio Code with project folder'
        }
      ];
      permissions = ['files:read', 'apps:launch'];
      riskLevel = 'LOW';
    } else if (isWeb) {
      const urlMatch = raw.match(/https?:\/\/[^\s]+/);
      const url = urlMatch ? urlMatch[0] : 'https://www.youtube.com';
      derivedSteps = [
        {
          id: 's1',
          name: 'Launch Web Browser',
          toolId: 'windows.launch_app',
          parameterTemplate: { appNameOrPath: url },
          description: `Open and verify active browser window on ${url}`
        }
      ];
      permissions = ['apps:launch'];
      riskLevel = 'LOW';
    }

    const newSkill: SkillDefinition = {
      id: skillId,
      name,
      description: raw,
      version: '1.0.0',
      category: isDev ? 'Developer' : isWeb ? 'Research' : 'Custom Automation',
      riskLevel,
      requiredPermissions: permissions,
      inputSchema: {},
      outputSchema: {},
      steps: derivedSteps,
      status: 'active',
      author: 'user',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      const res = await apiFetch('/api/v1/skills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSkill)
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to save skill');
      }

      const data = await res.json();
      setSkills((prev) => [data.skill, ...prev.filter((s) => s.id !== data.skill.id)]);
      setSelectedSkill(data.skill);
      setNaturalLanguageInput('');
      setRunMessage(`Skill "${data.skill.name}" successfully created and registered!`);
    } catch (err: any) {
      setErrorMessage(`Failed to create skill: ${err.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRunSkill = async (skillId: string) => {
    setIsRunning(true);
    setErrorMessage(null);
    setRunMessage(null);

    try {
      const res = await apiFetch(`/api/v1/skills/${skillId}/run`, {
        method: 'POST'
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to execute skill');
      }

      const data = await res.json();
      setRunMessage(`Skill execution started! Mission ID: ${data.missionId}`);

      if (onNavigateToMission) {
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
        navTimerRef.current = setTimeout(() => {
          onNavigateToMission(data.missionId);
        }, 1200);
      }
    } catch (err: any) {
      setErrorMessage(`Failed to run skill: ${err.message}`);
    } finally {
      setIsRunning(false);
    }
  };

  const handleDeleteSkill = async (skillId: string) => {
    if (confirmDeleteId !== skillId) {
      setConfirmDeleteId(skillId);
      return;
    }
    setConfirmDeleteId(null);

    try {
      const res = await apiFetch(`/api/v1/skills/${skillId}`, {
        method: 'DELETE'
      });

      if (res.ok) {
        const updated = skills.filter((s) => s.id !== skillId);
        setSkills(updated);
        setSelectedSkill(updated[0] || null);
        setRunMessage('Skill deleted successfully.');
      } else {
        const errData = await res.json();
        setErrorMessage(errData.error || 'Failed to delete skill');
      }
    } catch (err: any) {
      setErrorMessage(`Error deleting skill: ${err.message}`);
    }
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-background">
      {/* Left/Top Column: Skill List */}
      <div className="w-full lg:w-80 shrink-0 max-h-56 lg:max-h-none border-b lg:border-b-0 lg:border-r border-border bg-surface/30 flex flex-col min-h-0">
        <div className="p-3.5 sm:p-4 border-b border-border flex items-center justify-between shrink-0">
          <h3 className="text-xs font-semibold text-gray-200 uppercase tracking-wider flex items-center gap-2">
            <Cpu className="w-3.5 h-3.5 text-accent-cyan shrink-0" />
            <span>Skill Library ({skills.length})</span>
          </h3>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border/30">
          {isLoading && (
            <div className="p-6 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
              <Clock className="w-4 h-4 animate-spin text-accent-cyan" />
              <span>Loading skills...</span>
            </div>
          )}

          {!isLoading && skills.length === 0 && (
            <div className="p-6 text-center text-xs text-gray-500">
              No skills in library. Create your first skill below!
            </div>
          )}

          {skills.map((s) => (
            <div
              key={s.id}
              onClick={() => setSelectedSkill(s)}
              className={`p-3.5 cursor-pointer transition ${
                selectedSkill?.id === s.id
                  ? 'bg-surface-elevated border-l-2 border-accent-violet'
                  : 'hover:bg-surface-elevated/40'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-violet-950/60 text-violet-300 border border-violet-800/40">
                  {s.category}
                </span>
                <span className="text-[10px] text-gray-500 font-mono">v{s.version}</span>
              </div>
              <h4 className="text-xs font-semibold text-white truncate">{s.name}</h4>
              <p className="text-[11px] text-gray-400 line-clamp-2 mt-0.5">{s.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Right/Bottom Column: Skill Forge Canvas */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
        {/* Creator Bar */}
        <div className="glass-panel p-4 sm:p-5 rounded-xl space-y-3">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Plus className="w-4 h-4 text-accent-cyan shrink-0" />
            <span>Forge New Skill from Natural Language</span>
          </h3>
          <p className="text-xs text-gray-400 break-words">
            Describe a routine workflow in English or Hinglish. Skill Forge designs the pipeline, binds registered tools, evaluates permissions, and registers it directly into TRINEX's execution catalog.
          </p>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="text"
              value={naturalLanguageInput}
              onChange={(e) => setNaturalLanguageInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !isGenerating && void handleGenerateSkill()}
              placeholder="e.g. 'Inspect current project, launch VS Code, and verify secrets'..."
              className="flex-1 min-w-0 min-h-[42px] bg-surface-elevated border border-border text-xs rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
            />
            <button
              type="button"
              onClick={handleGenerateSkill}
              disabled={!naturalLanguageInput.trim() || isGenerating}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-accent-violet hover:bg-violet-600 text-xs font-medium text-white transition disabled:opacity-40 flex items-center justify-center gap-1.5 shrink-0"
            >
              {isGenerating ? (
                <>
                  <Clock className="w-3.5 h-3.5 animate-spin" />
                  <span>Designing...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Skill</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Status Notifications */}
        {runMessage && (
          <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-start sm:items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5 sm:mt-0" />
            <span className="break-words">{runMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs flex items-start sm:items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5 sm:mt-0" />
            <span className="break-words">{errorMessage}</span>
          </div>
        )}

        {/* Selected Skill Details */}
        {selectedSkill && (
          <div className="glass-panel p-4 sm:p-6 rounded-xl space-y-6">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-border/50 pb-4">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-mono text-gray-500 uppercase break-all">
                  {selectedSkill.id}
                </span>
                <h2 className="responsive-heading font-semibold text-white break-words">
                  {selectedSkill.name}
                </h2>
                <p className="text-xs text-gray-400 mt-1 break-words">
                  {selectedSkill.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  {selectedSkill.status}
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                  {selectedSkill.riskLevel} Risk
                </span>

                <button
                  type="button"
                  onClick={() => handleRunSkill(selectedSkill.id)}
                  disabled={isRunning}
                  className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-950/40 transition disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{isRunning ? 'Running...' : 'Run Skill'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDeleteSkill(selectedSkill.id)}
                  className={`min-h-[38px] min-w-[38px] flex items-center justify-center px-2.5 py-1.5 rounded-lg border transition text-xs ${
                    confirmDeleteId === selectedSkill.id
                      ? 'bg-rose-600 text-white border-rose-500 font-semibold'
                      : 'bg-surface hover:bg-rose-950/50 text-gray-400 hover:text-rose-400 border-border'
                  }`}
                  title={confirmDeleteId === selectedSkill.id ? 'Click again to confirm delete' : 'Delete Skill'}
                >
                  <Trash2 className="w-4 h-4" />
                  {confirmDeleteId === selectedSkill.id && <span className="ml-1">Confirm?</span>}
                </button>
              </div>
            </div>

            {/* Required Permissions */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-gray-300 uppercase tracking-wide flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-accent-cyan shrink-0" />
                <span>Required Permission Scopes</span>
              </h4>
              <div className="flex flex-wrap gap-2">
                {selectedSkill.requiredPermissions.map((perm) => (
                  <span
                    key={perm}
                    className="text-[11px] font-mono px-2.5 py-1 rounded-md bg-surface-elevated border border-border text-gray-300"
                  >
                    {perm}
                  </span>
                ))}
              </div>
            </div>

            {/* Step Pipeline Visualization */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-gray-300 uppercase tracking-wide flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-accent-violet shrink-0" />
                <span>Workflow Step Pipeline ({selectedSkill.steps.length} steps)</span>
              </h4>

              <div className="space-y-3">
                {selectedSkill.steps.map((step, idx) => (
                  <div
                    key={step.id}
                    className="p-3.5 rounded-lg bg-surface-elevated/70 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <span className="w-6 h-6 shrink-0 rounded-full bg-surface border border-border flex items-center justify-center text-[10px] font-mono text-gray-400">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <h5 className="text-xs font-semibold text-white break-words">
                          {step.name}
                        </h5>
                        <p className="text-[11px] text-gray-400 break-words">
                          {step.description}
                        </p>
                      </div>
                    </div>

                    <span className="self-start sm:self-center text-[10px] font-mono text-accent-cyan px-2 py-0.5 rounded bg-cyan-950/40 border border-cyan-800/40 shrink-0 break-all">
                      {step.toolId}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
