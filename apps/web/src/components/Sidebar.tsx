import React from 'react';
import {
  LayoutDashboard,
  Rocket,
  Compass,
  Cpu,
  Brain,
  History,
  FileCheck,
  Layers,
  ShoppingBag,
  Shield,
  Settings,
  Sparkles
} from 'lucide-react';

export type NavSection =
  | 'command_center'
  | 'mission_control'
  | 'digital_explorer'
  | 'skill_forge'
  | 'personal_brain'
  | 'mission_history'
  | 'proof_of_work'
  | 'integrations'
  | 'marketplace'
  | 'security_center'
  | 'settings';

interface SidebarProps {
  currentSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  activeMissionCount?: number;
  pendingApprovalCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentSection,
  onSelectSection,
  activeMissionCount = 0,
  pendingApprovalCount = 0
}) => {
  const navItems = [
    { id: 'command_center' as NavSection, label: 'Command Center', icon: LayoutDashboard },
    {
      id: 'mission_control' as NavSection,
      label: 'Mission Control',
      icon: Rocket,
      badge: activeMissionCount > 0 ? activeMissionCount : undefined
    },
    { id: 'digital_explorer' as NavSection, label: 'Digital World', icon: Compass },
    { id: 'skill_forge' as NavSection, label: 'Skill Forge', icon: Cpu },
    { id: 'personal_brain' as NavSection, label: 'Personal Brain', icon: Brain },
    { id: 'mission_history' as NavSection, label: 'Mission History', icon: History },
    { id: 'proof_of_work' as NavSection, label: 'Proof of Work', icon: FileCheck },
    { id: 'integrations' as NavSection, label: 'Integrations Hub', icon: Layers },
    { id: 'marketplace' as NavSection, label: 'Marketplace', icon: ShoppingBag },
    {
      id: 'security_center' as NavSection,
      label: 'Security Center',
      icon: Shield,
      alertBadge: pendingApprovalCount > 0 ? pendingApprovalCount : undefined
    },
    { id: 'settings' as NavSection, label: 'Settings', icon: Settings }
  ];

  return (
    <aside className="w-64 h-screen bg-surface border-r border-border flex flex-col justify-between select-none">
      <div>
        {/* Brand Header */}
        <div className="p-5 flex items-center gap-3 border-b border-border/50">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-violet-500/20">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="font-semibold text-sm tracking-tight text-white flex items-center gap-1.5">
              DeskPilot <span className="text-accent-cyan text-xs font-mono px-1 py-0.5 rounded bg-cyan-950/60 border border-cyan-800/40">AI</span>
            </h1>
            <p className="text-[10px] text-gray-400 font-medium">Your Digital World</p>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentSection === item.id;

            return (
              <button
                key={item.id}
                onClick={() => onSelectSection(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-accent-violet/15 text-accent-violet border border-accent-violet/30 shadow-sm'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-surface-elevated'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon className={`w-4 h-4 ${isActive ? 'text-accent-violet' : 'text-gray-400'}`} />
                  <span>{item.label}</span>
                </div>

                {item.badge !== undefined && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                    {item.badge}
                  </span>
                )}

                {item.alertBadge !== undefined && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse">
                    {item.alertBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* System Status Footer */}
      <div className="p-4 border-t border-border/50 text-[11px] text-gray-400 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>Local Agent Active</span>
        </div>
        <span className="font-mono text-gray-500 text-[10px]">v0.1.0</span>
      </div>
    </aside>
  );
};
