import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  MousePointer,
  Play,
  Plus,
  Redo2,
  Send,
  ShieldCheck,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ASSET_LIBRARY_ITEMS } from '../data/demoWorld';
import { applyWorldPatches } from '../engine/patcher';
import { addVersionSnapshot } from '../engine/storage';
import { verifyWorldBlueprint } from '../engine/verifier';
import { WorldEngine } from '../engine/WorldEngine';
import {
  GraphicsSettings,
  SavedWorldProject,
  Vec3,
  VerificationReport,
  WeatherType,
  WorldBlueprint,
  WorldEntity,
} from '../types/world';

interface EditorViewProps {
  project: SavedWorldProject;
  graphics: GraphicsSettings;
  onSaveProject: (next: SavedWorldProject) => void;
  onEnterPlay: () => void;
}

export function EditorView({
  project,
  graphics,
  onSaveProject,
  onEnterPlay,
}: EditorViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngine | null>(null);
  const bpRef = useRef<WorldBlueprint>(project.blueprint);
  bpRef.current = project.blueprint;

  const [tool, setTool] = useState<'select' | 'raise' | 'lower' | 'place'>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [placeAssetId, setPlaceAssetId] = useState(ASSET_LIBRARY_ITEMS[1].id);
  const [undoStack, setUndoStack] = useState<WorldBlueprint[]>([]);
  const [redoStack, setRedoStack] = useState<WorldBlueprint[]>([]);

  const [aiCommand, setAiCommand] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [report, setReport] = useState<VerificationReport | null>(null);

  const selectedEntity = project.blueprint.entities.find((e) => e.id === selectedId) || null;

  const commitBlueprint = (
    nextBp: WorldBlueprint,
    rebuildTerrain = false,
    label?: string
  ) => {
    setUndoStack((s) => [...s.slice(-19), structuredClone(bpRef.current)]);
    setRedoStack([]);
    const updated: SavedWorldProject = label
      ? addVersionSnapshot({ ...project, blueprint: nextBp }, label)
      : { ...project, blueprint: nextBp };
    onSaveProject(updated);

    if (rebuildTerrain) {
      engineRef.current?.rebuildWorld(nextBp, false);
    } else {
      engineRef.current?.setLighting(nextBp.lighting);
      nextBp.entities.forEach((ent) => engineRef.current?.syncEntityState(ent));
    }
  };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new WorldEngine(
      el,
      project.blueprint,
      project.playerState,
      'editor',
      graphics,
      {
        onSelectEntity: (id) => setSelectedId(id),
        onTerrainSculpt: (ix, iz, delta) => {
          const cur = bpRef.current;
          const deltas = { ...(cur.terrain.sculptDeltas || {}) };
          const key = `${ix},${iz}`;
          deltas[key] = Math.max(-12, Math.min(20, (deltas[key] || 0) + delta));
          const nextBp: WorldBlueprint = {
            ...cur,
            terrain: { ...cur.terrain, sculptDeltas: deltas },
          };
          commitBlueprint(nextBp, true);
          setStatusMsg(`Sculpted terrain at grid (${ix}, ${iz})`);
        },
        onPlaceAt: (pos: Vec3) => {
          const asset = ASSET_LIBRARY_ITEMS.find((a) => a.id === placeAssetId);
          if (!asset) return;
          const newEnt: WorldEntity = {
            id: `${asset.kind}_${Date.now().toString(36)}`,
            name: asset.name,
            category: asset.category,
            kind: asset.kind,
            position: pos,
            rotationY: 0,
            scale: 1,
            collisionRadius: asset.collisionRadius,
            interactable: asset.category !== 'structure',
            hostile: asset.kind === 'enemy' || asset.kind === 'golem' || asset.kind === 'dragon',
            health: asset.kind === 'dragon' ? 180 : asset.kind === 'golem' ? 95 : 60,
            maxHealth: asset.kind === 'dragon' ? 180 : asset.kind === 'golem' ? 95 : 60,
            damage: asset.kind === 'dragon' ? 18 : 10,
            patrolRadius: asset.category === 'npc' ? 8 : undefined,
            rewardGold: asset.kind === 'chest' ? 100 : asset.kind === 'crystal' ? 25 : undefined,
            rewardItem: asset.kind === 'chest' ? 'Ancient Relic' : asset.kind === 'crystal' ? 'Arcane Crystal' : undefined,
          };
          const nextBp: WorldBlueprint = {
            ...bpRef.current,
            entities: [...bpRef.current.entities, newEnt],
          };
          commitBlueprint(nextBp, false, `Placed ${asset.name}`);
          setSelectedId(newEnt.id);
          engineRef.current?.setSelectedEntity(newEnt.id);
          setStatusMsg(`Placed ${asset.name} at (${pos.x}, ${pos.z})`);
        },
      }
    );
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [project.id]);

  useEffect(() => {
    engineRef.current?.setEditorTool(tool);
  }, [tool]);

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, structuredClone(project.blueprint)]);
    onSaveProject({ ...project, blueprint: prev });
    engineRef.current?.rebuildWorld(prev, false);
    setStatusMsg('Undid last change.');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, structuredClone(project.blueprint)]);
    onSaveProject({ ...project, blueprint: next });
    engineRef.current?.rebuildWorld(next, false);
    setStatusMsg('Redid change.');
  };

  const updateSelected = (changes: Partial<WorldEntity>) => {
    if (!selectedEntity) return;
    const updatedEnt = { ...selectedEntity, ...changes };
    const nextBp: WorldBlueprint = {
      ...project.blueprint,
      entities: project.blueprint.entities.map((e) =>
        e.id === selectedEntity.id ? updatedEnt : e
      ),
    };
    commitBlueprint(nextBp, false);
  };

  const deleteSelected = () => {
    if (!selectedEntity) return;
    const id = selectedEntity.id;
    const nextBp: WorldBlueprint = {
      ...project.blueprint,
      entities: project.blueprint.entities.filter((e) => e.id !== id),
    };
    engineRef.current?.removeEntityMesh(id);
    commitBlueprint(nextBp, false, `Deleted ${selectedEntity.name}`);
    setSelectedId(null);
  };

  const handleAiModify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiCommand.trim() || aiBusy) return;
    setAiBusy(true);
    setStatusMsg('Applying AI command...');
    try {
      const resp = await fetch('/api/modify-world', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: aiCommand.trim(), blueprint: project.blueprint }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Modification failed.');
      const { next, changedTerrain } = applyWorldPatches(project.blueprint, data.operations || []);
      commitBlueprint(next, changedTerrain, `AI: "${aiCommand.trim()}"`);
      setStatusMsg(data.summary || 'AI modification applied.');
      setAiCommand('');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to apply command.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleVerify = (repair = false) => {
    const res = verifyWorldBlueprint(project.blueprint, repair);
    setReport(res.report);
    if (repair) {
      commitBlueprint(res.blueprint, true, 'World Verification Auto-Repair');
      setStatusMsg(`Auto-repaired world (score ${res.report.score}/100).`);
    } else {
      setStatusMsg(`Verification score: ${res.report.score}/100 (${res.report.issues.length} note(s))`);
    }
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col bg-[#090b0f] lg:flex-row">
      {/* Left Hierarchy & Tools */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/10 bg-[#0d1118] lg:w-72 lg:border-b-0 lg:border-r">
        <div className="border-b border-white/10 p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white truncate">
              {project.blueprint.name}
            </h2>
            <div className="flex items-center gap-1">
              <button
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="rounded p-1.5 text-[#a4b0c2] hover:bg-white/8 disabled:opacity-35 cursor-pointer"
                title="Undo"
              >
                <Undo2 size={14} />
              </button>
              <button
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="rounded p-1.5 text-[#a4b0c2] hover:bg-white/8 disabled:opacity-35 cursor-pointer"
                title="Redo"
              >
                <Redo2 size={14} />
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1">
            {[
              { id: 'select', icon: MousePointer, label: 'Select' },
              { id: 'raise', icon: ArrowUp, label: 'Raise' },
              { id: 'lower', icon: ArrowDown, label: 'Lower' },
              { id: 'place', icon: Plus, label: 'Place' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTool(t.id as typeof tool)}
                className={`flex flex-col items-center gap-1 rounded py-2 text-[10px] font-medium cursor-pointer ${
                  tool === t.id
                    ? 'bg-[#e59a38] text-[#0b0e14]'
                    : 'bg-white/5 text-[#b5bfd0] hover:bg-white/10'
                }`}
              >
                <t.icon size={13} />
                {t.label}
              </button>
            ))}
          </div>

          {tool === 'place' && (
            <select
              value={placeAssetId}
              onChange={(e) => setPlaceAssetId(e.target.value)}
              className="mt-2.5 w-full rounded border border-white/15 bg-[#141a24] px-2.5 py-1.5 text-xs text-white"
            >
              {ASSET_LIBRARY_ITEMS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.category})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex-1 overflow-y-auto world-scrollbar p-3 space-y-1 max-h-48 lg:max-h-none">
          <div className="px-2 pb-1 text-[11px] font-medium text-[#7e899c]">
            Scene Hierarchy ({project.blueprint.entities.length})
          </div>
          {project.blueprint.entities.map((e) => (
            <button
              key={e.id}
              onClick={() => {
                setSelectedId(e.id);
                engineRef.current?.setSelectedEntity(e.id);
              }}
              className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                selectedId === e.id
                  ? 'bg-[#e59a38]/20 text-[#f5b351]'
                  : 'text-[#bcc6d6] hover:bg-white/5'
              }`}
            >
              <span className="truncate">{e.name}</span>
              <span className="ml-2 text-[10px] capitalize text-[#7a8598] shrink-0">
                {e.kind.replace('_', ' ')}
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* Center Live 3D Canvas */}
      <main className="relative flex-1 min-h-[340px]">
        <div ref={mountRef} className="h-full w-full" />

        {/* AI Command Bar pinned at bottom center of viewport */}
        <form
          onSubmit={handleAiModify}
          className="absolute bottom-4 left-1/2 flex w-[min(600px,92%)] -translate-x-1/2 gap-2 rounded-lg border border-white/15 bg-[#0d1118]/94 p-2"
        >
          <input
            type="text"
            value={aiCommand}
            onChange={(e) => setAiCommand(e.target.value)}
            placeholder='AI Edit: "Add a giant castle on the hill" or "Make it rain at dusk"'
            className="flex-1 bg-transparent px-2 text-xs text-white placeholder-[#7c8799] focus:outline-none"
          />
          <button
            type="submit"
            disabled={aiBusy || !aiCommand.trim()}
            className="inline-flex items-center gap-1 rounded bg-[#e59a38] px-3 py-1.5 text-xs font-semibold text-[#0b0e14] disabled:opacity-50 cursor-pointer"
          >
            <Send size={12} />
            Apply
          </button>
        </form>

        {statusMsg && (
          <div className="pointer-events-none absolute left-4 top-4 rounded border border-white/15 bg-[#0d1118]/92 px-3 py-1.5 text-xs text-[#e2e7f0]">
            {statusMsg}
          </div>
        )}
      </main>

      {/* Right Inspector & Verification */}
      <aside className="flex w-full shrink-0 flex-col border-t border-white/10 bg-[#0d1118] lg:w-80 lg:border-l lg:border-t-0 overflow-y-auto world-scrollbar">
        <div className="border-b border-white/10 p-4 flex items-center justify-between gap-2">
          <button
            onClick={onEnterPlay}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#e59a38] px-3 py-2 text-xs font-semibold text-[#0b0e14] hover:bg-[#f5b351] cursor-pointer"
          >
            <Play size={13} />
            Play World
          </button>
          <button
            onClick={() => handleVerify(false)}
            className="inline-flex items-center gap-1 rounded-md border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/5 cursor-pointer"
            title="Run World Verification Agent"
          >
            <ShieldCheck size={13} />
            Verify
          </button>
        </div>

        {/* Selected Entity Inspector */}
        <div className="border-b border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-white">
              {selectedEntity ? selectedEntity.name : 'Inspector'}
            </h3>
            {selectedEntity && (
              <button
                onClick={deleteSelected}
                className="rounded p-1 text-red-400 hover:bg-red-950/40 cursor-pointer"
                title="Delete entity"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>

          {!selectedEntity ? (
            <p className="text-xs text-[#8893a6]">
              Click any object in the 3D scene or hierarchy to inspect its transform, scale, and color. Right-drag or Shift-drag to pan.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-[11px] text-[#8d98ab]">Name</label>
                <input
                  type="text"
                  value={selectedEntity.name}
                  onChange={(e) => updateSelected({ name: e.target.value })}
                  className="mt-1 w-full rounded border border-white/15 bg-[#141a24] px-2.5 py-1.5 text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['x', 'y', 'z'] as const).map((axis) => (
                  <div key={axis}>
                    <label className="text-[10px] uppercase text-[#8d98ab]">{axis}</label>
                    <input
                      type="number"
                      step={0.5}
                      value={Number(selectedEntity.position[axis].toFixed(1))}
                      onChange={(e) =>
                        updateSelected({
                          position: {
                            ...selectedEntity.position,
                            [axis]: Number(e.target.value),
                          },
                        })
                      }
                      className="mt-1 w-full rounded border border-white/15 bg-[#141a24] px-2 py-1 font-mono text-white tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-[#8d98ab]">Scale</label>
                  <input
                    type="number"
                    min={0.4}
                    max={3}
                    step={0.1}
                    value={Number(selectedEntity.scale.toFixed(1))}
                    onChange={(e) => updateSelected({ scale: Number(e.target.value) || 1 })}
                    className="mt-1 w-full rounded border border-white/15 bg-[#141a24] px-2 py-1 font-mono text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#8d98ab]">Rotation (rad)</label>
                  <input
                    type="number"
                    step={0.15}
                    value={Number(selectedEntity.rotationY.toFixed(2))}
                    onChange={(e) => updateSelected({ rotationY: Number(e.target.value) || 0 })}
                    className="mt-1 w-full rounded border border-white/15 bg-[#141a24] px-2 py-1 font-mono text-white tabular-nums"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Lighting & Weather */}
        <div className="border-b border-white/10 p-4 space-y-3 text-xs">
          <h3 className="font-semibold text-white">Environment & Lighting</h3>
          <div>
            <div className="flex justify-between text-[11px] text-[#8d98ab] tabular-nums">
              <span>Time of Day</span>
              <span>{project.blueprint.lighting.timeOfDay.toFixed(1)}h</span>
            </div>
            <input
              type="range"
              min={0}
              max={23.9}
              step={0.2}
              value={project.blueprint.lighting.timeOfDay}
              onChange={(e) =>
                commitBlueprint({
                  ...project.blueprint,
                  lighting: {
                    ...project.blueprint.lighting,
                    timeOfDay: Number(e.target.value),
                    autoCycle: false,
                  },
                })
              }
              className="mt-1 w-full accent-[#e59a38]"
            />
          </div>

          <div>
            <label className="text-[11px] text-[#8d98ab]">Weather</label>
            <select
              value={project.blueprint.lighting.weather}
              onChange={(e) =>
                commitBlueprint({
                  ...project.blueprint,
                  lighting: {
                    ...project.blueprint.lighting,
                    weather: e.target.value as WeatherType,
                  },
                })
              }
              className="mt-1 w-full rounded border border-white/15 bg-[#141a24] px-2.5 py-1.5 text-white"
            >
              <option value="clear">Clear</option>
              <option value="rain">Rain</option>
              <option value="snow">Snow</option>
              <option value="fog">Fog</option>
              <option value="storm">Storm</option>
              <option value="embers">Embers</option>
            </select>
          </div>

          <button
            onClick={() => {
              const nextSeed = Math.floor(Math.random() * 90000) + 1000;
              commitBlueprint(
                {
                  ...project.blueprint,
                  terrain: { ...project.blueprint.terrain, seed: nextSeed },
                },
                true,
                `Regenerated terrain seed ${nextSeed}`
              );
              setStatusMsg(`Regenerated terrain layout (seed ${nextSeed}).`);
            }}
            className="w-full rounded border border-white/15 py-2 text-xs text-[#d6dde8] hover:bg-white/5 cursor-pointer"
          >
            Regenerate Terrain Region
          </button>
        </div>

        {/* Verification Report */}
        {report && (
          <div className="p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <CheckCircle2
                  size={14}
                  className={report.passed ? 'text-emerald-400' : 'text-[#f5b351]'}
                />
                Verification Report
              </span>
              <span className="font-mono text-emerald-400 tabular-nums">
                {report.score}/100
              </span>
            </div>
            {report.issues.length === 0 ? (
              <p className="text-[#96a3b6]">No errors or warnings detected.</p>
            ) : (
              <div className="space-y-1.5">
                {report.issues.map((iss) => (
                  <div
                    key={iss.id}
                    className="rounded border border-white/10 bg-[#141a24] p-2 text-[11px] text-[#cad3e2]"
                  >
                    {iss.message}
                  </div>
                ))}
                {report.issues.some((i) => i.repairable && !i.repaired) && (
                  <button
                    onClick={() => handleVerify(true)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-[#e59a38] py-1.5 text-xs font-semibold text-[#0b0e14] cursor-pointer"
                  >
                    <Wrench size={12} />
                    Auto-Repair Issues
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
