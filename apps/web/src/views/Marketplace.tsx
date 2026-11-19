import React, { useState } from 'react';
import { ShoppingBag, Search, ShieldCheck, Download, Star, CheckCircle2, AlertCircle } from 'lucide-react';
import { SkillDefinition } from '@deskpilot/shared-types';
import { apiFetch } from '../App';

export const Marketplace: React.FC = () => {
  const [search, setSearch] = useState('');
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [catalog, setCatalog] = useState([
    {
      id: 'market_git_auditor',
      title: 'GitHub Repo Health & Security Audit',
      publisher: 'DeskPilot Official',
      isVerifiedPublisher: true,
      category: 'Developer Tools',
      rating: 4.9,
      downloads: 1420,
      description: 'Performs pre-commit git checks, scans for leaked API secrets, and inspects branch divergency.',
      permissions: ['files:read', 'system:diagnostics'],
      risk: 'LOW' as const,
      installed: true,
      skillDefinition: {
        id: 'skill_git_auditor',
        name: 'GitHub Repo Health & Security Audit',
        description: 'Performs pre-commit git checks, scans for leaked API secrets, and inspects branch divergency.',
        version: '1.2.0',
        category: 'Developer Tools',
        riskLevel: 'LOW' as const,
        requiredPermissions: ['files:read', 'system:diagnostics'],
        inputSchema: {},
        outputSchema: {},
        steps: [
          {
            id: 's1',
            name: 'Inspect Workspace & Git',
            toolId: 'developer.inspect_project',
            parameterTemplate: { projectPath: '.' },
            description: 'Scan git status, branches, and package boundaries'
          },
          {
            id: 's2',
            name: 'Scan System Tools',
            toolId: 'windows.discover_apps',
            parameterTemplate: { forceRefresh: false },
            description: 'Enumerate developer CLI tooling'
          }
        ],
        status: 'active' as const,
        author: 'DeskPilot Official',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    },
    {
      id: 'market_mongodb_sync',
      title: 'MongoDB Atlas Sync & Inspector',
      publisher: 'Database Ops Group',
      isVerifiedPublisher: true,
      category: 'Databases',
      rating: 4.8,
      downloads: 980,
      description: 'Tests Atlas database connectivity, guides secure IP whitelist configuration, and redacts credentials.',
      permissions: ['secrets:write', 'system:diagnostics'],
      risk: 'MEDIUM' as const,
      installed: false,
      skillDefinition: {
        id: 'skill_mongodb_sync',
        name: 'MongoDB Atlas Sync & Inspector',
        description: 'Tests Atlas database connectivity, guides secure IP whitelist configuration, and redacts credentials.',
        version: '1.0.0',
        category: 'Databases',
        riskLevel: 'MEDIUM' as const,
        requiredPermissions: ['secrets:write', 'system:diagnostics'],
        inputSchema: {},
        outputSchema: {},
        steps: [
          {
            id: 's1',
            name: 'Verify Database Secret Vault',
            toolId: 'security.generate_secret',
            parameterTemplate: { secretName: 'MONGODB_CREDENTIALS', type: 'generic' },
            description: 'Ensure database tokens are protected in local vault'
          }
        ],
        status: 'active' as const,
        author: 'Database Ops Group',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    },
    {
      id: 'market_browser_researcher',
      title: 'Universal Web Research Assistant',
      publisher: 'Autonomous Labs',
      isVerifiedPublisher: false,
      category: 'Research',
      rating: 4.6,
      downloads: 620,
      description: 'Automates documentation lookups and navigates to official project resources.',
      permissions: ['apps:launch'],
      risk: 'LOW' as const,
      installed: false,
      skillDefinition: {
        id: 'skill_browser_researcher',
        name: 'Universal Web Research Assistant',
        description: 'Automates documentation lookups and navigates to official project resources.',
        version: '1.1.0',
        category: 'Research',
        riskLevel: 'LOW' as const,
        requiredPermissions: ['apps:launch'],
        inputSchema: {},
        outputSchema: {},
        steps: [
          {
            id: 's1',
            name: 'Navigate to Documentation',
            toolId: 'windows.launch_app',
            parameterTemplate: { appNameOrPath: 'https://github.com' },
            description: 'Open developer documentation in web browser'
          }
        ],
        status: 'active' as const,
        author: 'Autonomous Labs',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    }
  ]);

  const handleInstallSkill = async (item: typeof catalog[0]) => {
    setInstallingId(item.id);
    setStatusMessage(null);

    try {
      const res = await apiFetch('/api/v1/skills/marketplace/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          marketplaceSkillId: item.id,
          skill: item.skillDefinition
        })
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to install skill');
      }

      setCatalog((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, installed: true } : c))
      );
      setStatusMessage(`Skill "${item.title}" successfully installed into your active Skill Library!`);
    } catch (err: any) {
      setStatusMessage(`Error installing skill: ${err.message}`);
    } finally {
      setInstallingId(null);
    }
  };

  const filteredCatalog = catalog.filter(
    (item) =>
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase()) ||
      item.category.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-accent-violet" />
            <span>Skill Marketplace</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Discover community and verified enterprise automation skills. All imported skills are sandboxed and risk-audited before installation.
          </p>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search catalog..."
            className="bg-surface-elevated border border-border text-xs rounded-lg pl-8 pr-3 py-1.5 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet w-60"
          />
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {filteredCatalog.map((item) => (
          <div key={item.id} className="glass-panel p-5 rounded-xl space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-gray-400 uppercase">{item.category}</span>
                <span className="flex items-center gap-1 text-[11px] text-amber-400 font-mono">
                  <Star className="w-3 h-3 fill-current" />
                  <span>{item.rating}</span>
                </span>
              </div>

              <h4 className="text-sm font-semibold text-white">{item.title}</h4>
              <p className="text-xs text-gray-400 leading-relaxed">{item.description}</p>
            </div>

            <div className="space-y-3 pt-3 border-t border-border/40">
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span className="flex items-center gap-1">
                  {item.isVerifiedPublisher && <ShieldCheck className="w-3.5 h-3.5 text-accent-cyan" />}
                  <span>{item.publisher}</span>
                </span>
                <span
                  className={`text-[9px] font-mono uppercase px-1.5 py-0.2 rounded ${
                    item.risk === 'MEDIUM' ? 'bg-amber-950/60 text-amber-300' : 'bg-emerald-950/60 text-emerald-300'
                  }`}
                >
                  {item.risk} Risk
                </span>
              </div>

              <button
                disabled={item.installed || installingId === item.id}
                onClick={() => handleInstallSkill(item)}
                className={`w-full py-1.5 rounded-lg text-xs font-medium transition flex items-center justify-center gap-1.5 ${
                  item.installed
                    ? 'bg-surface text-gray-500 border border-border cursor-default'
                    : 'bg-accent-violet hover:bg-violet-600 text-white'
                }`}
              >
                {item.installed ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Installed & Verified</span>
                  </>
                ) : installingId === item.id ? (
                  <span>Installing...</span>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Install Skill</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
