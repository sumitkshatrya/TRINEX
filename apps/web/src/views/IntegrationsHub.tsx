import React from 'react';
import { Layers, CheckCircle2, ShieldCheck, ExternalLink, RefreshCw } from 'lucide-react';

export const IntegrationsHub: React.FC = () => {
  const integrations = [
    {
      id: 'windows_agent',
      name: 'Windows 11 Native Local Agent',
      status: 'Connected',
      type: 'Local IPC / Process',
      description: 'Discovers installed applications, launches verified binaries, and inspects window handles.',
      permissions: ['apps:discover', 'apps:launch', 'system:diagnostics']
    },
    {
      id: 'vscode',
      name: 'Visual Studio Code',
      status: 'Connected',
      type: 'Editor & Extension Host',
      description: 'Workspace project inspection, code navigation, and safe extension audit.',
      permissions: ['files:read', 'apps:launch']
    },
    {
      id: 'mongodb',
      name: 'MongoDB Atlas',
      status: 'Configured',
      type: 'Database Service',
      description: 'Cluster health diagnostics, user management guidance, and connection string testing.',
      permissions: ['database:inspect']
    },
    {
      id: 'github',
      name: 'GitHub CLI & API',
      status: 'Ready',
      type: 'Version Control',
      description: 'Repository status, commit audit, and branch verification.',
      permissions: ['files:read']
    },
    {
      id: 'playwright',
      name: 'Playwright Browser Operator',
      status: 'Standby',
      type: 'Automated Browser',
      description: 'Accessibility tree, DOM navigation, and official web workflows.',
      permissions: ['browser:navigate']
    }
  ];

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-6 max-w-5xl mx-auto">
      <div>
        <h2 className="text-xl font-semibold text-white flex items-center gap-2">
          <Layers className="w-5 h-5 text-accent-cyan" />
          <span>Integrations Hub</span>
        </h2>
        <p className="text-xs text-gray-400 mt-0.5">
          Manage local Windows agents, cloud databases, IDEs, and external service connectors with transparent permission scopes.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {integrations.map((item) => (
          <div key={item.id} className="glass-panel p-5 rounded-xl space-y-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-mono text-gray-500 uppercase">{item.type}</span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  {item.status}
                </span>
              </div>
              <h4 className="text-sm font-semibold text-white">{item.name}</h4>
              <p className="text-xs text-gray-400 mt-1">{item.description}</p>
            </div>

            <div className="pt-3 border-t border-border/40 flex items-center justify-between text-[11px]">
              <div className="flex flex-wrap gap-1">
                {item.permissions.map((p) => (
                  <span key={p} className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-surface border border-border text-gray-400">
                    {p}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
