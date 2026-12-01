import React, { useEffect } from 'react';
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
  Sparkles,
  X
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
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentSection,
  onSelectSection,
  activeMissionCount = 0,
  pendingApprovalCount = 0,
  isMobileOpen = false,
  onCloseMobile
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

  // Close drawer on Escape key for keyboard accessibility
  useEffect(() => {
    if (!isMobileOpen || !onCloseMobile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen, onCloseMobile]);

  const handleSelect = (id: NavSection) => {
    onSelectSection(id);
    onCloseMobile?.();
  };

  const sidebarContent = (
    <aside
      aria-label="Primary Navigation"
      className="w-64 max-w-[85vw] h-full bg-surface border-r border-border flex flex-col justify-between select-none overflow-hidden"
    >
      <div className="flex-1 flex flex-col min-h-0">
        {/* Brand Header */}
        <div className="p-4 sm:p-5 flex items-center justify-between gap-3 border-b border-border/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-tr from-emerald-500/90 via-cyan-500/80 to-teal-400/80 p-0.5 shadow-lg shadow-emerald-500/20">
              <div className="w-full h-full rounded-[10px] bg-background flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-emerald-400" />
              </div>
            </div>
            <div className="min-w-0">
              <h1 className="font-semibold text-sm tracking-tight text-white flex items-center gap-1.5 truncate">
                TRINEX{' '}
                <span className="text-accent-cyan text-xs font-mono px-1 py-0.5 rounded bg-cyan-950/60 border border-cyan-800/40">
                  AI
                </span>
              </h1>
              <p className="text-[10px] text-gray-400 font-medium truncate">Voice-First AI Platform</p>
            </div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-gray-400 hover:text-white hover:bg-surface-elevated transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentSection === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-gradient-to-r from-emerald-500/15 to-cyan-500/10 text-emerald-300 border border-emerald-500/35 shadow-sm shadow-emerald-500/10'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-surface-elevated/80'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </div>

                {item.badge !== undefined && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 shrink-0">
                    {item.badge}
                  </span>
                )}

                {item.alertBadge !== undefined && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse shrink-0">
                    {item.alertBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* System Status Footer */}
      <div className="p-4 border-t border-border/50 text-[11px] text-gray-400 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <span className="truncate">TRINEX Agent Active</span>
        </div>
        <span className="font-mono text-gray-500 text-[10px] shrink-0">v0.1.0</span>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop / Large Laptop Persistent Sidebar */}
      <div className="hidden lg:flex h-full shrink-0">{sidebarContent}</div>

      {/* Mobile & Tablet Slide-Over Drawer */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Drawer"
        >
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full flex">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
