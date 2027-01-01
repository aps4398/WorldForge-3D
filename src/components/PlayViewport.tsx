import {
  Backpack,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Flashlight,
  Hammer,
  Layers,
  Pause,
  Play,
  Save,
  ScrollText,
  Send,
  ShoppingBag,
  Sparkles,
  Sun,
  Sword,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CRAFTING_RECIPES } from '../data/demoWorld';
import { soundEngine } from '../engine/audio';
import { applyWorldPatches } from '../engine/patcher';
import { addVersionSnapshot, exportBlueprintJson } from '../engine/storage';
import { WorldEngine } from '../engine/WorldEngine';
import {
  AudioSettings,
  GraphicsSettings,
  PlayerState,
  SavedWorldProject,
  WorldEntity,
  WorldQuest,
} from '../types/world';

interface PlayViewportProps {
  project: SavedWorldProject;
  graphics: GraphicsSettings;
  audioSettings: AudioSettings;
  onUpdateAudio: (next: AudioSettings) => void;
  onSaveProject: (next: SavedWorldProject) => void;
  onOpenEditor: () => void;
  onExitHome: () => void;
}

interface ChatLine {
  speaker: 'player' | 'npc';
  text: string;
}

export function PlayViewport({
  project,
  graphics,
  audioSettings,
  onUpdateAudio,
  onSaveProject,
  onOpenEditor,
  onExitHome,
}: PlayViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngine | null>(null);
  const projectRef = useRef<SavedWorldProject>(project);
  projectRef.current = project;

  const [hud, setHud] = useState({
    health: project.playerState.health,
    maxHealth: project.playerState.maxHealth,
    stamina: project.playerState.stamina,
    maxStamina: project.playerState.maxStamina,
    position: project.playerState.position,
    fps: 60,
    timeOfDay: project.blueprint.lighting.timeOfDay,
    activeVehicle: null as string | null,
    inWater: false,
  });

  const [dockOpen, setDockOpen] = useState(true);
  const [paused, setPaused] = useState(false);
  const [activePanel, setActivePanel] = useState<'none' | 'quests' | 'inventory' | 'ai'>('none');
  const [interactPrompt, setInteractPrompt] = useState<{ entity: WorldEntity; label: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [signModal, setSignModal] = useState<{ title: string; text: string } | null>(null);

  // NPC Dialogue state
  const [activeNpc, setActiveNpc] = useState<WorldEntity | null>(null);
  const [npcMessages, setNpcMessages] = useState<ChatLine[]>([]);
  const [npcInput, setNpcInput] = useState('');
  const [npcLoading, setNpcLoading] = useState(false);
  const dialogueCacheRef = useRef(new Map<string, ChatLine[]>());

  // AI Live Modification state
  const [aiCommand, setAiCommand] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  const [cameraMode, setCameraMode] = useState<'third' | 'first'>(project.playerState.cameraMode);
  const [flashlightOn, setFlashlightOn] = useState(project.playerState.flashlightOn);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  };

  const progressQuest = (
    current: SavedWorldProject,
    matcher: (q: WorldQuest, obj: WorldQuest['objectives'][number]) => boolean
  ): SavedWorldProject => {
    let changed = false;
    let rewardGold = 0;
    let rewardXp = 0;
    const completedTitles: string[] = [];
    const newItems: PlayerState['inventory'] = [];

    const nextQuests = current.blueprint.quests.map((q) => {
      if (q.status === 'completed') return q;
      const nextObjs = q.objectives.map((obj) => {
        if (obj.completed) return obj;
        if (!matcher(q, obj)) return obj;
        changed = true;
        const count = Math.min(obj.requiredCount, obj.currentCount + 1);
        return {
          ...obj,
          currentCount: count,
          completed: count >= obj.requiredCount,
        };
      });
      const allDone = nextObjs.length > 0 && nextObjs.every((o) => o.completed);
      if (allDone) {
        rewardGold += q.rewardGold;
        rewardXp += q.rewardXp;
        completedTitles.push(q.title);
        if (q.rewardItem) {
          newItems.push({
            id: `item_${Date.now()}_${q.id}`,
            name: q.rewardItem,
            category: 'relic',
            quantity: 1,
            description: `Awarded for completing "${q.title}".`,
          });
        }
        return { ...q, objectives: nextObjs, status: 'completed' as const };
      }
      return { ...q, objectives: nextObjs };
    });

    if (!changed) return current;
    if (completedTitles.length > 0) {
      soundEngine.playChime('quest');
      showToast(`Quest Complete: ${completedTitles.join(', ')} (+${rewardXp} XP, +${rewardGold}g)`);
    }

    const totalXp = current.playerState.xp + rewardXp;
    const nextLevel = 1 + Math.floor(totalXp / 250);
    const inv = [...current.playerState.inventory];
    newItems.forEach((ni) => {
      const existing = inv.find((x) => x.name === ni.name);
      if (existing) existing.quantity += 1;
      else inv.push(ni);
    });

    return {
      ...current,
      blueprint: { ...current.blueprint, quests: nextQuests },
      playerState: {
        ...current.playerState,
        gold: current.playerState.gold + rewardGold,
        xp: totalXp,
        level: nextLevel,
        inventory: inv,
      },
    };
  };

  const addItemToInventory = (
    state: PlayerState,
    itemName: string,
    category: PlayerState['inventory'][number]['category'],
    description: string
  ): PlayerState => {
    const inv = [...state.inventory];
    const found = inv.find((x) => x.name === itemName);
    if (found) found.quantity += 1;
    else {
      inv.push({
        id: `item_${Date.now().toString(36)}`,
        name: itemName,
        category,
        quantity: 1,
        description,
      });
    }
    return { ...state, inventory: inv };
  };

  const handleEntityInteract = (entity: WorldEntity) => {
    const current = projectRef.current;
    const engine = engineRef.current;

    if (entity.category === 'vehicle') {
      engine?.enterVehicle(entity.id);
      showToast(`Driving ${entity.name} — WASD to steer, E to exit`);
      return;
    }

    if (entity.category === 'npc') {
      soundEngine.playChime('talk');
      setActiveNpc(entity);
      const cached = dialogueCacheRef.current.get(entity.id);
      if (cached) {
        setNpcMessages(cached);
      } else {
        const opening = entity.dialogue?.[0] || `Greetings, traveler. I am ${entity.name}.`;
        const init: ChatLine[] = [{ speaker: 'npc', text: opening }];
        dialogueCacheRef.current.set(entity.id, init);
        setNpcMessages(init);
      }
      setPaused(true);
      engine?.setPaused(true);

      const updated = progressQuest(
        current,
        (_q, obj) => obj.type === 'talk' && obj.targetEntityId === entity.id
      );
      if (updated !== current) onSaveProject(updated);
      return;
    }

    if (entity.kind === 'sign') {
      soundEngine.playChime('talk');
      setSignModal({
        title: entity.name,
        text: entity.signText || entity.description || 'Weathered wooden signpost.',
      });
      return;
    }

    if (entity.kind === 'campfire') {
      const nextPs = {
        ...current.playerState,
        health: current.playerState.maxHealth,
        stamina: current.playerState.maxStamina,
      };
      engine?.updatePlayerStats({ health: nextPs.health, stamina: nextPs.stamina });
      soundEngine.playChime('pickup');
      showToast('Rested by the campfire — Health & Stamina restored.');
      onSaveProject({ ...current, playerState: nextPs });
      return;
    }

    if (entity.kind === 'save_beacon') {
      const livePs = engine?.getPlayerState() || current.playerState;
      const snap = addVersionSnapshot(
        { ...current, playerState: livePs },
        `Save Beacon checkpoint at (${livePs.position.x.toFixed(0)}, ${livePs.position.z.toFixed(0)})`
      );
      onSaveProject(snap);
      soundEngine.playChime('quest');
      showToast('World progress saved locally.');
      return;
    }

    if (entity.kind === 'door') {
      const nextOpened = !entity.opened;
      const nextEnt = { ...entity, opened: nextOpened };
      const nextEntities = current.blueprint.entities.map((e) =>
        e.id === entity.id ? nextEnt : e
      );
      engine?.syncEntityState(nextEnt);
      soundEngine.playChime('pickup');
      let updated: SavedWorldProject = {
        ...current,
        blueprint: { ...current.blueprint, entities: nextEntities },
      };
      updated = progressQuest(
        updated,
        (_q, obj) => obj.type === 'interact' && obj.targetEntityId === entity.id
      );
      onSaveProject(updated);
      showToast(nextOpened ? `${entity.name} opened.` : `${entity.name} closed.`);
      return;
    }

    if (entity.kind === 'chest') {
      if (entity.opened) {
        showToast('This chest is already empty.');
        return;
      }
      const nextEnt = { ...entity, opened: true };
      const nextEntities = current.blueprint.entities.map((e) =>
        e.id === entity.id ? nextEnt : e
      );
      engine?.syncEntityState(nextEnt);
      soundEngine.playChime('chest');
      let nextPs = {
        ...current.playerState,
        gold: current.playerState.gold + (entity.rewardGold || 80),
      };
      if (entity.rewardItem) {
        nextPs = addItemToInventory(
          nextPs,
          entity.rewardItem,
          'relic',
          `Recovered from ${entity.name}.`
        );
      }
      let updated: SavedWorldProject = {
        ...current,
        blueprint: { ...current.blueprint, entities: nextEntities },
        playerState: nextPs,
      };
      updated = progressQuest(
        updated,
        (_q, obj) => obj.type === 'interact' && obj.targetEntityId === entity.id
      );
      onSaveProject(updated);
      showToast(
        `Found ${entity.rewardItem || 'Treasure'} (+${entity.rewardGold || 80} gold)!`
      );
      return;
    }

    if (entity.kind === 'crystal' || entity.kind === 'collectible') {
      if (entity.collected) return;
      const nextEnt = { ...entity, collected: true };
      const nextEntities = current.blueprint.entities.map((e) =>
        e.id === entity.id ? nextEnt : e
      );
      engine?.syncEntityState(nextEnt);
      soundEngine.playChime('pickup');
      const itemName = entity.rewardItem || entity.name;
      let nextPs = addItemToInventory(
        current.playerState,
        itemName,
        'resource',
        'A shimmering shard gathered from the realm.'
      );
      nextPs = { ...nextPs, gold: nextPs.gold + (entity.rewardGold || 20) };
      let updated: SavedWorldProject = {
        ...current,
        blueprint: { ...current.blueprint, entities: nextEntities },
        playerState: nextPs,
      };
      updated = progressQuest(
        updated,
        (_q, obj) =>
          obj.type === 'collect' &&
          (!obj.targetEntityId || obj.targetEntityId === entity.id)
      );
      onSaveProject(updated);
      showToast(`Collected ${itemName} (+${entity.rewardGold || 20}g)`);
      return;
    }

    if (entity.kind === 'switch') {
      const nextEnt = { ...entity, activated: true };
      const nextEntities = current.blueprint.entities.map((e) =>
        e.id === entity.id
          ? nextEnt
          : e.kind === 'portal'
            ? { ...e, activated: true }
            : e
      );
      engine?.syncEntityState(nextEnt);
      soundEngine.playChime('portal');
      showToast('Wardstone activated! The ancient portal is now charged.');
      onSaveProject({
        ...current,
        blueprint: { ...current.blueprint, entities: nextEntities },
      });
      return;
    }

    if (entity.kind === 'portal') {
      const target = entity.portalTarget || { x: 0, y: 8, z: 24 };
      engine?.teleportPlayer(target);
      soundEngine.playChime('portal');
      showToast(`Warped via ${entity.name}!`);
    }
  };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new WorldEngine(
      el,
      project.blueprint,
      project.playerState,
      'play',
      graphics,
      {
        onInteractPrompt: (entity, label) => {
          setInteractPrompt(entity ? { entity, label } : null);
        },
        onInteract: (entity) => handleEntityInteract(entity),
        onPlayerHudUpdate: (snap) => setHud(snap),
        onEnemyHit: (enemy, defeated) => {
          const current = projectRef.current;
          const nextEntities = current.blueprint.entities.map((e) =>
            e.id === enemy.id ? { ...e, health: enemy.health, defeated: enemy.defeated } : e
          );
          let updated: SavedWorldProject = {
            ...current,
            blueprint: { ...current.blueprint, entities: nextEntities },
          };
          if (defeated) {
            updated = {
              ...updated,
              playerState: {
                ...updated.playerState,
                xp: updated.playerState.xp + (enemy.kind === 'dragon' ? 220 : 65),
                gold: updated.playerState.gold + (enemy.kind === 'dragon' ? 140 : 30),
              },
            };
            updated = progressQuest(
              updated,
              (_q, obj) =>
                obj.type === 'defeat' &&
                (!obj.targetEntityId || obj.targetEntityId === enemy.id)
            );
            showToast(`Defeated ${enemy.name}!`);
          }
          onSaveProject(updated);
        },
        onPlayerDamaged: (_amt, nextHealth) => {
          if (nextHealth <= 0) {
            const current = projectRef.current;
            engine.teleportPlayer(current.blueprint.spawn);
            engine.updatePlayerStats({ health: current.playerState.maxHealth });
            showToast('Respawned at sanctuary.');
          }
        },
        onPausedToggle: () => {
          setPaused((prev) => {
            const next = !prev;
            engine.setPaused(next);
            return next;
          });
        },
      }
    );

    engineRef.current = engine;
    soundEngine.startAmbience(project.blueprint.sound.ambience, project.blueprint.sound.musicMood);

    const autoSave = window.setInterval(() => {
      const livePs = engine.getPlayerState();
      onSaveProject({ ...projectRef.current, playerState: livePs });
    }, 15000);

    return () => {
      clearInterval(autoSave);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      const finalPs = engine.getPlayerState();
      onSaveProject({ ...projectRef.current, playerState: finalPs });
      soundEngine.stopAmbience();
      engine.dispose();
      engineRef.current = null;
    };
  }, [project.id]);

  // Keyboard shortcut H to collapse/expand bottom dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyH') setDockOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSendNpcMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNpc || !npcInput.trim() || npcLoading) return;
    const text = npcInput.trim();
    setNpcInput('');
    const nextHistory: ChatLine[] = [...npcMessages, { speaker: 'player', text }];
    setNpcMessages(nextHistory);
    setNpcLoading(true);
    try {
      const resp = await fetch('/api/npc-dialogue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          npcName: activeNpc.name,
          npcRole: activeNpc.kind,
          personality: activeNpc.personality || 'Friendly local resident',
          worldName: project.blueprint.name,
          worldSummary: project.blueprint.description.slice(0, 300),
          playerMessage: text,
          activeQuestTitle: project.blueprint.quests.find((q) => q.status === 'active')?.title,
          history: nextHistory.slice(-6),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not reach NPC.');
      const updated: ChatLine[] = [...nextHistory, { speaker: 'npc', text: data.reply }];
      dialogueCacheRef.current.set(activeNpc.id, updated);
      setNpcMessages(updated);
    } catch (err) {
      const fallback = err instanceof Error ? err.message : 'Unable to respond right now.';
      setNpcMessages([...nextHistory, { speaker: 'npc', text: `(${fallback})` }]);
    } finally {
      setNpcLoading(false);
    }
  };

  const handleBuyItem = (item: { name: string; price: number; type: 'potion' | 'gear' | 'resource' }) => {
    if (project.playerState.gold < item.price) {
      showToast('Not enough gold.');
      return;
    }
    const nextPs = addItemToInventory(
      { ...project.playerState, gold: project.playerState.gold - item.price },
      item.name,
      item.type,
      `Purchased from ${activeNpc?.name || 'merchant'}.`
    );
    soundEngine.playChime('pickup');
    onSaveProject({ ...project, playerState: nextPs });
    showToast(`Purchased ${item.name} (-${item.price}g)`);
  };

  const handleUsePotion = (name: string) => {
    const idx = project.playerState.inventory.findIndex((i) => i.name === name);
    if (idx < 0) return;
    const inv = [...project.playerState.inventory];
    if (inv[idx].quantity > 1) inv[idx] = { ...inv[idx], quantity: inv[idx].quantity - 1 };
    else inv.splice(idx, 1);
    const nextHp = Math.min(project.playerState.maxHealth, project.playerState.health + 45);
    const nextStam = project.playerState.maxStamina;
    engineRef.current?.updatePlayerStats({ health: nextHp, stamina: nextStam });
    soundEngine.playChime('pickup');
    onSaveProject({
      ...project,
      playerState: { ...project.playerState, inventory: inv, health: nextHp, stamina: nextStam },
    });
    showToast(`Used ${name} (+45 HP).`);
  };

  const handleCraft = (recipeId: string) => {
    const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;
    const inv = project.playerState.inventory.map((i) => ({ ...i }));
    for (const req of recipe.ingredients) {
      const found = inv.find((i) => i.name === req.name);
      if (!found || found.quantity < req.quantity) {
        showToast(`Missing ${req.quantity}× ${req.name}.`);
        return;
      }
    }
    for (const req of recipe.ingredients) {
      const idx = inv.findIndex((i) => i.name === req.name);
      if (inv[idx].quantity <= req.quantity) inv.splice(idx, 1);
      else inv[idx].quantity -= req.quantity;
    }
    const nextPs = addItemToInventory(
      { ...project.playerState, inventory: inv },
      recipe.outputItem.name,
      recipe.outputItem.category,
      recipe.outputItem.description
    );
    soundEngine.playChime('quest');
    onSaveProject({ ...project, playerState: nextPs });
    showToast(`Crafted ${recipe.name}!`);
  };

  const handleAiModify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiCommand.trim() || aiBusy) return;
    setAiBusy(true);
    try {
      const resp = await fetch('/api/modify-world', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: aiCommand.trim(),
          blueprint: project.blueprint,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Modification failed.');
      const { next, changedTerrain } = applyWorldPatches(project.blueprint, data.operations || []);
      const snapped = addVersionSnapshot(
        { ...project, blueprint: next },
        `AI Modify: "${aiCommand.trim()}"`
      );
      onSaveProject(snapped);
      if (changedTerrain) {
        engineRef.current?.rebuildWorld(next, false);
      } else {
        engineRef.current?.setLighting(next.lighting);
        next.entities.forEach((ent) => engineRef.current?.syncEntityState(ent));
      }
      soundEngine.playChime('quest');
      showToast(data.summary || 'World updated.');
      setAiCommand('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to apply command.');
    } finally {
      setAiBusy(false);
    }
  };

  const closeNpc = () => {
    setActiveNpc(null);
    setPaused(false);
    engineRef.current?.setPaused(false);
  };

  const formatClock = (h: number) => {
    const hrs = Math.floor(((h % 24) + 24) % 24);
    const mins = Math.floor((h % 1) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  return (
    <div className="relative h-[calc(100vh-4rem)] w-full overflow-hidden bg-[#090b0f] select-none">
      {/* Dedicated WebGL container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Minimal Top-Left Title Badge */}
      <div className="pointer-events-none fixed left-5 top-[78px] z-20 flex flex-col gap-1">
        <div className="rounded-md border border-white/12 bg-[#0b0e14]/88 px-3.5 py-2">
          <div className="font-display text-sm font-semibold text-white">
            {project.blueprint.name}
          </div>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-[#9aa5b8] tabular-nums">
            <span>{formatClock(hud.timeOfDay)}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{project.blueprint.lighting.weather}</span>
            <span aria-hidden="true">·</span>
            <span>{hud.fps} FPS</span>
          </div>
        </div>
      </div>

      {/* Toast Banner */}
      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-[80px] z-30 -translate-x-1/2 rounded-md border border-[#e59a38]/50 bg-[#10141b]/95 px-4 py-2 text-xs font-medium text-[#f9f4eb]">
          {toast}
        </div>
      )}

      {/* Contextual Interact Prompt */}
      {interactPrompt && !activeNpc && !paused && (
        <button
          type="button"
          onClick={() => handleEntityInteract(interactPrompt.entity)}
          className="fixed bottom-28 left-1/2 z-20 -translate-x-1/2 inline-flex items-center gap-2 rounded-md border border-[#e59a38]/60 bg-[#0d1118]/94 px-4 py-2 text-xs font-medium text-white cursor-pointer hover:bg-[#1a2230]"
        >
          <span className="rounded bg-[#e59a38] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0b0e14]">
            E
          </span>
          {interactPrompt.label}
        </button>
      )}

      {/* Active Drawer above bottom dock (Quests / Inventory / AI Command) */}
      {activePanel !== 'none' && !paused && (
        <div className="fixed bottom-24 left-1/2 z-30 w-[min(680px,94vw)] -translate-x-1/2 rounded-lg border border-white/15 bg-[#0e1219]/96 p-5 shadow-2xl">
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <h3 className="font-display text-sm font-semibold text-white">
              {activePanel === 'quests'
                ? 'Active Quests'
                : activePanel === 'inventory'
                  ? 'Inventory & Crafting'
                  : 'AI World Modification'}
            </h3>
            <button
              onClick={() => setActivePanel('none')}
              className="rounded p-1 text-[#95a0b3] hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {activePanel === 'quests' && (
            <div className="max-h-64 space-y-3 overflow-y-auto world-scrollbar pr-1">
              {project.blueprint.quests.map((q) => (
                <div key={q.id} className="rounded-md border border-white/10 bg-[#141922] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white">{q.title}</span>
                    <span
                      className={`text-[11px] font-medium capitalize ${
                        q.status === 'completed' ? 'text-emerald-400' : 'text-[#f5b351]'
                      }`}
                    >
                      {q.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#9ca7ba]">{q.description}</p>
                  <div className="mt-2.5 space-y-1">
                    {q.objectives.map((o) => (
                      <div key={o.id} className="flex items-center justify-between text-xs">
                        <span className={o.completed ? 'line-through text-emerald-400/80' : 'text-[#d5dce8]'}>
                          {o.targetName}
                        </span>
                        <span className="font-mono text-[11px] text-[#8d98ab] tabular-nums">
                          {o.currentCount}/{o.requiredCount}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activePanel === 'inventory' && (
            <div className="grid max-h-64 grid-cols-1 gap-4 overflow-y-auto world-scrollbar sm:grid-cols-2">
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#98a3b5]">Items</div>
                {project.playerState.inventory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded border border-white/10 bg-[#141922] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-white">
                        {item.name} ×{item.quantity}
                      </div>
                      <div className="text-[11px] text-[#8c97a9]">{item.description}</div>
                    </div>
                    {item.category === 'potion' && (
                      <button
                        onClick={() => handleUsePotion(item.name)}
                        className="ml-2 rounded bg-[#e59a38] px-2 py-1 text-[11px] font-semibold text-[#0b0e14] cursor-pointer shrink-0"
                      >
                        Use
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#98a3b5]">Crafting</div>
                {CRAFTING_RECIPES.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded border border-white/10 bg-[#141922] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-white">{r.name}</div>
                      <div className="text-[11px] text-[#8c97a9]">
                        Needs {r.ingredients.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </div>
                    </div>
                    <button
                      onClick={() => handleCraft(r.id)}
                      className="ml-2 inline-flex items-center gap-1 rounded border border-white/20 px-2 py-1 text-[11px] text-white hover:bg-white/10 cursor-pointer shrink-0"
                    >
                      <Hammer size={11} />
                      Craft
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activePanel === 'ai' && (
            <form onSubmit={handleAiModify} className="space-y-3">
              <p className="text-xs text-[#9ca7ba]">
                Modify this world live without losing existing content. Try "Make the environment nighttime" or "Add a watchtower near the village".
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiCommand}
                  onChange={(e) => setAiCommand(e.target.value)}
                  placeholder="Type a world modification command..."
                  className="flex-1 rounded-md border border-white/15 bg-[#141922] px-3 py-2 text-xs text-white placeholder-[#6f7b8f] focus:border-[#e59a38] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={aiBusy || !aiCommand.trim()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#e59a38] px-4 py-2 text-xs font-semibold text-[#0b0e14] disabled:opacity-50 cursor-pointer"
                >
                  <Send size={13} />
                  {aiBusy ? 'Applying...' : 'Apply'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`fixed bottom-4 left-1/2 z-20 w-[min(940px,95vw)] -translate-x-1/2 transition-transform duration-200 ${
          dockOpen ? 'translate-y-0' : 'translate-y-[calc(100%-26px)]'
        }`}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-t-md border border-b-0 border-white/15 bg-[#0e1219]/95 px-3 py-1 text-[11px] font-medium text-[#b5bfd0] hover:text-white cursor-pointer"
          >
            {dockOpen ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/15 bg-[#0d1118]/94 px-4 py-2.5 shadow-xl">
          {/* Vital Stats */}
          <div className="flex items-center gap-4">
            <div className="w-24">
              <div className="flex justify-between font-mono text-[10px] text-[#b8c2d2] tabular-nums">
                <span>HP</span>
                <span>{hud.health}</span>
              </div>
              <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-[#d9534f] transition-all duration-150"
                  style={{ width: `${Math.max(0, (hud.health / hud.maxHealth) * 100)}%` }}
                />
              </div>
            </div>
            <div className="w-20 hidden sm:block">
              <div className="flex justify-between font-mono text-[10px] text-[#b8c2d2] tabular-nums">
                <span>STM</span>
                <span>{hud.stamina}</span>
              </div>
              <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-[#e59a38] transition-all duration-150"
                  style={{ width: `${Math.max(0, (hud.stamina / hud.maxStamina) * 100)}%` }}
                />
              </div>
            </div>
            <div className="hidden md:flex items-center gap-2 font-mono text-[11px] text-[#d4dce8] tabular-nums">
              <span>Lv.{project.playerState.level}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#f5b351]">{project.playerState.gold}g</span>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setActivePanel((p) => (p === 'quests' ? 'none' : 'quests'))}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                activePanel === 'quests' ? 'bg-[#e59a38] text-[#0b0e14]' : 'bg-white/8 text-[#e2e7f0] hover:bg-white/15'
              }`}
              title="Quests"
            >
              <ScrollText size={13} />
              <span className="hidden sm:inline">Quests</span>
            </button>
            <button
              onClick={() => setActivePanel((p) => (p === 'inventory' ? 'none' : 'inventory'))}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                activePanel === 'inventory' ? 'bg-[#e59a38] text-[#0b0e14]' : 'bg-white/8 text-[#e2e7f0] hover:bg-white/15'
              }`}
              title="Inventory & Crafting"
            >
              <Backpack size={13} />
              <span className="hidden sm:inline">Bag</span>
            </button>
            <button
              onClick={() => setActivePanel((p) => (p === 'ai' ? 'none' : 'ai'))}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                activePanel === 'ai' ? 'bg-[#e59a38] text-[#0b0e14]' : 'bg-white/8 text-[#e2e7f0] hover:bg-white/15'
              }`}
              title="AI World Command"
            >
              <Sparkles size={13} />
              <span className="hidden sm:inline">Modify</span>
            </button>
            <button
              onClick={() => {
                const next = engineRef.current?.toggleCameraMode() || 'third';
                setCameraMode(next);
              }}
              className="inline-flex items-center gap-1 rounded bg-white/8 px-2.5 py-1.5 text-xs text-[#e2e7f0] hover:bg-white/15 cursor-pointer"
              title="Switch 1st / 3rd person camera"
            >
              <Eye size={13} />
              <span className="hidden lg:inline">{cameraMode === 'third' ? '3rd' : '1st'}</span>
            </button>
            <button
              onClick={() => {
                const next = engineRef.current?.toggleFlashlight() || false;
                setFlashlightOn(next);
              }}
              className={`rounded p-1.5 cursor-pointer ${
                flashlightOn ? 'bg-[#e59a38] text-[#0b0e14]' : 'bg-white/8 text-[#e2e7f0] hover:bg-white/15'
              }`}
              title="Flashlight (F)"
            >
              <Flashlight size={13} />
            </button>
            <button
              onClick={() => {
                const nextTime = (hud.timeOfDay + 6) % 24;
                engineRef.current?.setLighting({ timeOfDay: nextTime });
              }}
              className="rounded bg-white/8 p-1.5 text-[#e2e7f0] hover:bg-white/15 cursor-pointer"
              title="Cycle time of day"
            >
              <Sun size={13} />
            </button>
            <button
              onClick={() => {
                const next = { ...audioSettings, muted: !audioSettings.muted };
                onUpdateAudio(next);
                soundEngine.applySettings(next);
              }}
              className="rounded bg-white/8 p-1.5 text-[#e2e7f0] hover:bg-white/15 cursor-pointer"
              title="Toggle audio mute"
            >
              {audioSettings.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
            <button
              onClick={onOpenEditor}
              className="rounded bg-white/8 p-1.5 text-[#e2e7f0] hover:bg-white/15 cursor-pointer"
              title="Open World Editor"
            >
              <Layers size={13} />
            </button>
            <button
              onClick={() => {
                setPaused(true);
                engineRef.current?.setPaused(true);
              }}
              className="rounded bg-white/8 p-1.5 text-[#e2e7f0] hover:bg-white/15 cursor-pointer"
              title="Pause (Esc)"
            >
              <Pause size={13} />
            </button>
          </div>
        </div>
        <div className="mt-1 hidden sm:block text-center font-mono text-[10px] text-[#98a3b6]/80">
          WASD Move · Shift Sprint · Space Jump · Drag Mouse Look · Click / J Attack · E Interact · F Light · H Dock
        </div>
      </div>

      {/* Mobile Touch Controls */}
      <div className="md:hidden fixed bottom-28 left-4 z-20 grid grid-cols-3 gap-1">
        <div />
        <button
          onPointerDown={() => engineRef.current?.setMobileInput({ moveZ: 1 })}
          onPointerUp={() => engineRef.current?.setMobileInput({ moveZ: 0 })}
          onPointerLeave={() => engineRef.current?.setMobileInput({ moveZ: 0 })}
          className="h-11 w-11 rounded-md border border-white/20 bg-[#0d1118]/85 text-xs font-semibold text-white"
        >
          W
        </button>
        <div />
        <button
          onPointerDown={() => engineRef.current?.setMobileInput({ moveX: -1 })}
          onPointerUp={() => engineRef.current?.setMobileInput({ moveX: 0 })}
          onPointerLeave={() => engineRef.current?.setMobileInput({ moveX: 0 })}
          className="h-11 w-11 rounded-md border border-white/20 bg-[#0d1118]/85 text-xs font-semibold text-white"
        >
          A
        </button>
        <button
          onPointerDown={() => engineRef.current?.setMobileInput({ moveZ: -1 })}
          onPointerUp={() => engineRef.current?.setMobileInput({ moveZ: 0 })}
          onPointerLeave={() => engineRef.current?.setMobileInput({ moveZ: 0 })}
          className="h-11 w-11 rounded-md border border-white/20 bg-[#0d1118]/85 text-xs font-semibold text-white"
        >
          S
        </button>
        <button
          onPointerDown={() => engineRef.current?.setMobileInput({ moveX: 1 })}
          onPointerUp={() => engineRef.current?.setMobileInput({ moveX: 0 })}
          onPointerLeave={() => engineRef.current?.setMobileInput({ moveX: 0 })}
          className="h-11 w-11 rounded-md border border-white/20 bg-[#0d1118]/85 text-xs font-semibold text-white"
        >
          D
        </button>
      </div>

      <div className="md:hidden fixed bottom-28 right-4 z-20 flex flex-col gap-2">
        <button
          onClick={() => engineRef.current?.triggerJump()}
          className="h-11 px-3 rounded-md border border-white/20 bg-[#0d1118]/85 text-xs font-semibold text-white"
        >
          Jump
        </button>
        <button
          onClick={() => engineRef.current?.triggerAttack()}
          className="h-11 px-3 rounded-md border border-[#e59a38]/50 bg-[#1c222d]/90 text-xs font-semibold text-[#f5b351] inline-flex items-center justify-center gap-1"
        >
          <Sword size={13} />
          Hit
        </button>
      </div>

      {/* Sign Modal */}
      {signModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-white/15 bg-[#10141b] p-6">
            <h3 className="font-display text-lg font-semibold text-[#f5b351]">
              {signModal.title}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-[#dbe2ee]">{signModal.text}</p>
            <button
              onClick={() => setSignModal(null)}
              className="mt-5 w-full rounded-md bg-[#e59a38] py-2 text-xs font-semibold text-[#0b0e14] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* NPC Dialogue & Shop Modal */}
      {activeNpc && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-lg rounded-lg border border-white/15 bg-[#10141b] p-6">
            <div className="flex items-start justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  {activeNpc.name}
                </h3>
                <p className="text-xs capitalize text-[#96a2b5]">{activeNpc.kind.replace('_', ' ')}</p>
              </div>
              <button
                onClick={closeNpc}
                className="rounded p-1 text-[#9ca7ba] hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 max-h-56 space-y-2.5 overflow-y-auto world-scrollbar pr-1">
              {npcMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`rounded-md px-3.5 py-2 text-xs leading-relaxed ${
                    m.speaker === 'player'
                      ? 'ml-10 bg-[#e59a38]/20 text-[#f5e7cf]'
                      : 'mr-10 bg-[#171d27] text-[#dce3ef]'
                  }`}
                >
                  {m.text}
                </div>
              ))}
              {npcLoading && (
                <div className="text-xs text-[#8d98ab]">Thinking...</div>
              )}
            </div>

            <form onSubmit={handleSendNpcMessage} className="mt-4 flex gap-2">
              <input
                type="text"
                value={npcInput}
                onChange={(e) => setNpcInput(e.target.value)}
                placeholder={`Speak to ${activeNpc.name}...`}
                className="flex-1 rounded-md border border-white/15 bg-[#151b25] px-3 py-2 text-xs text-white placeholder-[#6f7b8f] focus:border-[#e59a38] focus:outline-none"
              />
              <button
                type="submit"
                disabled={npcLoading || !npcInput.trim()}
                className="rounded-md bg-[#e59a38] px-4 py-2 text-xs font-semibold text-[#0b0e14] disabled:opacity-50 cursor-pointer"
              >
                Send
              </button>
            </form>

            {activeNpc.shopItems && activeNpc.shopItems.length > 0 && (
              <div className="mt-5 border-t border-white/10 pt-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-white">
                    <ShoppingBag size={13} />
                    Provisions
                  </span>
                  <span className="font-mono text-[#f5b351] tabular-nums">
                    {project.playerState.gold}g available
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {activeNpc.shopItems.map((si) => (
                    <button
                      key={si.name}
                      onClick={() => handleBuyItem(si)}
                      className="rounded border border-white/12 bg-[#161c26] px-2.5 py-2 text-left text-xs hover:border-[#e59a38] cursor-pointer"
                    >
                      <div className="font-medium text-white truncate">{si.name}</div>
                      <div className="font-mono text-[11px] text-[#f5b351] tabular-nums">
                        {si.price}g
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pause Menu */}
      {paused && !activeNpc && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/72 p-4">
          <div className="w-full max-w-sm rounded-lg border border-white/15 bg-[#10141b] p-6">
            <h2 className="font-display text-xl font-semibold text-white">Paused</h2>
            <p className="mt-1 text-xs text-[#94a0b2]">{project.blueprint.name}</p>
            <div className="mt-5 space-y-2.5">
              <button
                onClick={() => {
                  setPaused(false);
                  engineRef.current?.setPaused(false);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#e59a38] py-2.5 text-sm font-semibold text-[#0b0e14] cursor-pointer"
              >
                <Play size={15} />
                Resume
              </button>
              <button
                onClick={() => {
                  const livePs = engineRef.current?.getPlayerState() || project.playerState;
                  onSaveProject(
                    addVersionSnapshot({ ...project, playerState: livePs }, 'Manual Save')
                  );
                  showToast('World saved.');
                  setPaused(false);
                  engineRef.current?.setPaused(false);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-white/15 py-2.5 text-sm text-white hover:bg-white/5 cursor-pointer"
              >
                <Save size={15} />
                Save Checkpoint
              </button>
              <button
                onClick={() => exportBlueprintJson(project)}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-white/15 py-2.5 text-sm text-white hover:bg-white/5 cursor-pointer"
              >
                <Compass size={15} />
                Export Blueprint JSON
              </button>
              <button
                onClick={onOpenEditor}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-white/15 py-2.5 text-sm text-white hover:bg-white/5 cursor-pointer"
              >
                <Layers size={15} />
                Open in World Editor
              </button>
              <button
                onClick={onExitHome}
                className="w-full py-2 text-xs text-[#94a0b2] hover:text-white cursor-pointer"
              >
                Return to Home
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
