import React, { useState } from 'react';
import { ShoppingBag, Search, ShieldCheck, Download, Star, ExternalLink, AlertTriangle } from 'lucide-react';

export const Marketplace: React.FC = () => {
  const [search, setSearch] = useState('');

  const catalog = [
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
      risk: 'LOW',
      installed: true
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
      permissions: ['database:inspect', 'secrets:write'],
      risk: 'MEDIUM',
      installed: false
    },
    {
      id: 'market_browser_researcher',
      title: 'Universal Web Research Assistant',
      publisher: 'Autonomous Labs',
      isVerifiedPublisher: false,
      category: 'Research',
      rating: 4.6,
      downloads: 620,
      description: 'Automates documentation lookups and summarizes API changelogs via Playwright DOM extraction.',
      permissions: ['browser:navigate'],
      risk: 'MEDIUM',
      installed: false
    }
  ];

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

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {catalog.map((item) => (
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
                disabled={item.installed}
                className={`w-full py-1.5 rounded-lg text-xs font-medium transition ${
                  item.installed
                    ? 'bg-surface text-gray-500 border border-border cursor-default'
                    : 'bg-accent-violet hover:bg-violet-600 text-white'
                }`}
              >
                {item.installed ? 'Installed & Verified' : 'Install Skill'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
