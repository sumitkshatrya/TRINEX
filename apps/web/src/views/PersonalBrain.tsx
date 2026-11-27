import React, { useState } from 'react';
import { Brain, Trash2, Plus, ShieldCheck } from 'lucide-react';
import { MemoryEntry } from '@deskpilot/shared-types';

interface PersonalBrainProps {
  memories: MemoryEntry[];
  onAddMemory: (category: string, key: string, content: string) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

export const PersonalBrain: React.FC<PersonalBrainProps> = ({
  memories,
  onAddMemory,
  onDeleteMemory
}) => {
  const [newKey, setNewKey] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState('preference');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [filterCategory, setFilterCategory] = useState<string>('all');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newContent.trim()) return;

    setIsSubmitting(true);
    try {
      await onAddMemory(newCategory, newKey.trim(), newContent.trim());
      setNewKey('');
      setNewContent('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filtered =
    filterCategory === 'all'
      ? memories
      : memories.filter((m) => m.category === filterCategory);

  return (
    <div className="page-scroll-container">
      <div className="page-inner-container space-y-6">
        {/* Header */}
        <div className="space-y-1">
          <h2 className="responsive-heading font-semibold text-white flex items-center gap-2">
            <Brain className="w-5 h-5 text-accent-violet shrink-0" />
            <span>Personal Brain &amp; Context Memory</span>
          </h2>
          <p className="text-xs text-gray-400 break-words">
            User-approved context, preferences, and workspace rules. Memory is strictly inspectable, editable, and never stores credentials or secret tokens.
          </p>
        </div>

        {/* Add Memory Form */}
        <div className="glass-panel p-4 sm:p-5 rounded-xl space-y-4">
          <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
            <Plus className="w-4 h-4 text-accent-cyan shrink-0" />
            <span>Record Approved Memory</span>
          </h3>

          <form onSubmit={handleCreate} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full min-h-[40px] bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white focus:outline-none focus:border-accent-violet"
              >
                <option value="preference">User Preference</option>
                <option value="project_context">Project Context</option>
                <option value="workflow_rule">Workflow Rule</option>
                <option value="environment_fact">Environment Fact</option>
              </select>

              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Memory Key (e.g. primary_editor, preferred_language)..."
                className="w-full min-h-[40px] md:col-span-2 bg-surface-elevated border border-border text-xs rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
              />
            </div>

            <textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Describe the context fact or rule (e.g. 'Always use npm workspaces and strict TypeScript for all project packages')..."
              rows={2}
              className="w-full bg-surface-elevated border border-border text-xs rounded-lg p-3 text-white placeholder-gray-500 focus:outline-none focus:border-accent-violet"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!newKey.trim() || !newContent.trim() || isSubmitting}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-lg bg-accent-violet hover:bg-violet-600 text-xs font-medium text-white transition disabled:opacity-40"
              >
                Save Approved Memory
              </button>
            </div>
          </form>
        </div>

        {/* Memory Entries List */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-xs font-semibold text-gray-300 uppercase tracking-wider">
              Stored Memories ({filtered.length})
            </h3>

            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {['all', 'preference', 'project_context', 'workflow_rule'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(cat)}
                  className={`min-h-[34px] text-[11px] px-2.5 py-1 rounded-md transition ${
                    filterCategory === cat
                      ? 'bg-accent-violet/20 text-accent-violet border border-accent-violet/30'
                      : 'text-gray-400 hover:text-gray-200 border border-transparent'
                  }`}
                >
                  {cat.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((m) => (
              <div
                key={m.id}
                className="glass-panel p-4 rounded-xl space-y-2 flex flex-col justify-between min-w-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-cyan-950/60 text-cyan-300 border border-cyan-800/40">
                      {m.category}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(m.id)}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center text-gray-500 hover:text-rose-400 transition rounded-lg hover:bg-rose-500/10"
                      title="Delete Memory"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <h4 className="text-xs font-semibold text-white font-mono break-all">
                    {m.key}
                  </h4>
                  <p className="text-xs text-gray-300 mt-1 leading-relaxed break-words">
                    {m.content}
                  </p>
                </div>

                <div className="pt-2 border-t border-border/40 flex items-center justify-between text-[10px] text-gray-500">
                  <span className="flex items-center gap-1 text-emerald-400">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Approved</span>
                  </span>
                  <span>{new Date(m.createdAt).toLocaleDateString()}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
