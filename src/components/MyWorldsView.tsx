import {
  Copy,
  Download,
  History,
  Layers,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { exportBlueprintJson } from '../engine/storage';
import { SavedWorldProject } from '../types/world';

interface MyWorldsViewProps {
  projects: SavedWorldProject[];
  activeProjectId: string;
  onOpenProject: (project: SavedWorldProject, mode: 'play' | 'editor') => void;
  onDuplicate: (project: SavedWorldProject) => void;
  onRename: (projectId: string, name: string) => void;
  onDelete: (projectId: string) => void;
  onImportProject: (project: SavedWorldProject) => void;
  onRestoreVersion: (projectId: string, versionId: string) => void;
}

export function MyWorldsView({
  projects,
  activeProjectId,
  onOpenProject,
  onDuplicate,
  onRename,
  onDelete,
  onImportProject,
  onRestoreVersion,
}: MyWorldsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [historyOpenId, setHistoryOpenId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const proj: SavedWorldProject = parsed.project || parsed;
      if (!proj?.blueprint?.name || !Array.isArray(proj?.blueprint?.entities)) {
        throw new Error('Invalid WorldForge project JSON file.');
      }
      proj.id = `${proj.blueprint.id || 'imported'}-${Date.now().toString(36)}`;
      proj.blueprint.id = proj.id;
      onImportProject(proj);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import project.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold text-white">My Worlds</h1>
          <p className="mt-2 text-sm text-[#98a3b6]">
            Projects persist locally in IndexedDB with version snapshots and JSON import/export.
          </p>
        </div>
        <div>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            onChange={handleFile}
            className="hidden"
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/5 cursor-pointer"
          >
            <Upload size={14} />
            Import World JSON
          </button>
        </div>
      </div>

      {importError && (
        <div className="mt-4 rounded-md border border-red-500/40 bg-red-950/35 px-4 py-2.5 text-xs text-red-200">
          {importError}
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {projects.map((p) => {
          const isActive = p.id === activeProjectId;
          const isEditing = editingId === p.id;
          return (
            <div
              key={p.id}
              className={`flex flex-col justify-between rounded-lg border bg-[#10141b] p-5 ${
                isActive ? 'border-[#e59a38]/55' : 'border-white/10'
              }`}
            >
              <div>
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (draftName.trim()) onRename(p.id, draftName.trim());
                      setEditingId(null);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      autoFocus
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="flex-1 rounded border border-white/20 bg-[#141a24] px-2 py-1 text-sm text-white"
                    />
                    <button
                      type="submit"
                      className="rounded bg-[#e59a38] px-2.5 py-1 text-xs font-semibold text-[#0b0e14] cursor-pointer"
                    >
                      Save
                    </button>
                  </form>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <h2
                      onClick={() => {
                        setEditingId(p.id);
                        setDraftName(p.blueprint.name);
                      }}
                      title="Click to rename"
                      className="font-display text-lg font-semibold text-white cursor-pointer hover:text-[#f5b351] truncate"
                    >
                      {p.blueprint.name}
                    </h2>
                    <span className="font-mono text-[11px] text-[#7f8a9d] tabular-nums shrink-0">
                      v{p.blueprint.version}
                    </span>
                  </div>
                )}

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8b96a8]">
                  <span className="capitalize">{p.blueprint.style}</span>
                  <span aria-hidden="true">·</span>
                  <span>{p.blueprint.entities.length} objects</span>
                  <span aria-hidden="true">·</span>
                  <span>{p.blueprint.quests.length} quests</span>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[#a3aebf] line-clamp-2">
                  {p.blueprint.tagline || p.blueprint.originalPrompt}
                </p>

                {historyOpenId === p.id && (
                  <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3">
                    <div className="text-[11px] font-medium text-[#8d98ab]">
                      Version Snapshots
                    </div>
                    {p.history.slice(0, 5).map((snap) => (
                      <div
                        key={snap.id}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate text-[#cbd5e1]">{snap.label}</span>
                        <button
                          onClick={() => {
                            onRestoreVersion(p.id, snap.id);
                            setHistoryOpenId(null);
                          }}
                          className="text-[#f5b351] hover:underline cursor-pointer shrink-0"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-5 space-y-3 border-t border-white/8 pt-4">
                <div className="flex gap-2">
                  <button
                    onClick={() => onOpenProject(p, 'play')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded bg-[#e59a38] px-3 py-2 text-xs font-semibold text-[#0b0e14] hover:bg-[#f5b351] cursor-pointer"
                  >
                    <Play size={13} />
                    Play
                  </button>
                  <button
                    onClick={() => onOpenProject(p, 'editor')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/5 cursor-pointer"
                  >
                    <Layers size={13} />
                    Edit
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs text-[#8d98ab]">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => onDuplicate(p)}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                      title="Duplicate world"
                    >
                      <Copy size={13} />
                      Copy
                    </button>
                    <button
                      onClick={() => exportBlueprintJson(p)}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                      title="Export JSON"
                    >
                      <Download size={13} />
                      Export
                    </button>
                    <button
                      onClick={() =>
                        setHistoryOpenId((cur) => (cur === p.id ? null : p.id))
                      }
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                      title="Version history"
                    >
                      <History size={13} />
                      History
                    </button>
                  </div>
                  {projects.length > 1 && (
                    <button
                      onClick={() => onDelete(p.id)}
                      className="text-red-400/85 hover:text-red-300 cursor-pointer"
                      title="Delete world"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
