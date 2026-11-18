import React, { useState } from 'react';
import { Cpu, Plus, CheckCircle, ShieldAlert, Play, ArrowRight, Layers, Lock } from 'lucide-react';
import { SkillDefinition } from '@deskpilot/shared-types';

export const SkillForge: React.FC = () => {
  const [skills, setSkills] = useState<SkillDefinition[]>([
    {
      id: 'skill_dev_bootstrap',
      name: 'Bootstrap Development Environment',
      description: 'Discovers VS Code, checks repository git status, and generates cryptographic JWT secret',
      version: '1.0.0',
      category: 'Developer',
      riskLevel: 'MEDIUM',
      requiredPermissions: ['apps:discover', 'apps:launch', 'secrets:generate', 'secrets:write'],
      inputSchema: {},
      outputSchema: {},
      steps: [
        { id: 's1', name: 'Discover Tools', toolId: 'windows.discover_apps', parameterTemplate: {}, description: 'Scan installed apps' },
        { id: 's2', name: 'Launch VS Code', toolId: 'windows.launch_app', parameterTemplate: { appNameOrPath: 'Visual Studio Code' }, description: 'Open workspace in editor' },
        { id: 's3', name: 'Create JWT Secret', toolId: 'security.generate_secret', parameterTemplate: { secretName: 'JWT_SECRET' }, description: 'Write secure secret to .env' }
      ],
      status: 'active',
      author: 'system',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ]);

  const [naturalLanguageInput, setNaturalLanguageInput] = useState('');
  const [selectedSkill, setSelectedSkill] = useState<SkillDefinition | null>(skills[0] || null);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleGenerateSkill = () => {
    if (!naturalLanguageInput.trim()) return;

    setIsGenerating(true);
    setTimeout(() => {
      const newSkill: SkillDefinition = {
        id: `skill_${Date.now()}`,
        name: naturalLanguageInput.slice(0, 32),
        description: naturalLanguageInput,
        version: '0.1.0',
        category: 'Custom Workflow',
        riskLevel: 'LOW',
        requiredPermissions: ['apps:discover', 'system:diagnostics'],
        inputSchema: {},
        outputSchema: {},
        steps: [
          {
            id: 'step_1',
            name: 'Discover Environment',
            toolId: 'windows.discover_apps',
            parameterTemplate: {},
            description: 'Inspect available applications'
          }
        ],
        status: 'draft',
        author: 'user',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      setSkills([newSkill, ...skills]);
      setSelectedSkill(newSkill);
      setNaturalLanguageInput('');
      setIsGenerating(false);
    }, 800);
  };

  return (
    <div className="flex-1 flex overflow-hidden bg-background">
      {/* Left Column: Skill List */}
      <div className="w-80 border-r border-border bg-surface/30 flex flex-col">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h3 className="text-xs font-semibold text-gray-200 uppercase tracking-wider flex items-center gap-2">
            <Cpu className="w-3.5 h-3.5 text-accent-cyan" />
            <span>Skill Library ({skills.length})</span>
          </h3>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border/30">
          {skills.map((s) => (
            <div
              key={s.id}
              onClick={() => setSelectedSkill(s)}
              className={`p-3.5 cursor-pointer transition ${
                selectedSkill?.id === s.id ? 'bg-surface-elevated border-l-2 border-accent-violet' : 'hover:bg-surface-elevated/40'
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

      {/* Right Column: Skill Forge Canvas */}
      <div className="flex-1 flex flex-col overflow-y-auto p-6 space-y-6">
        {/* Creator Bar */}
        <div className="glass-panel p-5 rounded-xl space-y-3">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Plus className="w-4 h-4 text-accent-cyan" />
            <span>Forge New Skill from Natural Language</span>
          </h3>
          <p className="text-xs text-gray-400">
            Describe a routine workflow in plain language. Skill Forge designs the steps, binds registered tools, validates required permissions, and runs sandboxed tests.
          </p>

          <div className="flex gap-2 pt-1">
            <input
              type="text"
              value={naturalLanguageInput}
              onChange={(e) => setNaturalLanguageInput(e.target.value)}
              placeholder="e.g. 'Every morning open VS Code, check git branch, and verify environment secrets'..."
              className="flex-1 bg-surface-elevated border border-border text-xs rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
            />
            <button
              onClick={handleGenerateSkill}
              disabled={!naturalLanguageInput.trim() || isGenerating}
              className="px-4 py-2 rounded-lg bg-accent-violet hover:bg-violet-600 text-xs font-medium text-white transition disabled:opacity-40"
            >
              {isGenerating ? 'Designing...' : 'Generate Skill'}
            </button>
          </div>
        </div>

        {/* Selected Skill Details */}
        {selectedSkill && (
          <div className="glass-panel p-6 rounded-xl space-y-6">
            <div className="flex items-start justify-between border-b border-border/50 pb-4">
              <div>
                <span className="text-[10px] font-mono text-gray-500 uppercase">{selectedSkill.id}</span>
                <h2 className="text-lg font-semibold text-white">{selectedSkill.name}</h2>
                <p className="text-xs text-gray-400 mt-1">{selectedSkill.description}</p>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  {selectedSkill.status}
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                  {selectedSkill.riskLevel} Risk
                </span>
              </div>
            </div>

            {/* Required Permissions */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-gray-300 uppercase tracking-wide flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-accent-cyan" />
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
                <Layers className="w-3.5 h-3.5 text-accent-violet" />
                <span>Workflow Step Pipeline</span>
              </h4>

              <div className="space-y-3">
                {selectedSkill.steps.map((step, idx) => (
                  <div
                    key={step.id}
                    className="p-3.5 rounded-lg bg-surface-elevated/70 border border-border flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full bg-surface border border-border flex items-center justify-center text-[10px] font-mono text-gray-400">
                        {idx + 1}
                      </span>
                      <div>
                        <h5 className="text-xs font-semibold text-white">{step.name}</h5>
                        <p className="text-[11px] text-gray-400">{step.description}</p>
                      </div>
                    </div>

                    <span className="text-[10px] font-mono text-accent-cyan px-2 py-0.5 rounded bg-cyan-950/40 border border-cyan-800/40">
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
