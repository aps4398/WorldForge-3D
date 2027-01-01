import { WorldBlueprint, WorldPatchOperation } from '../types/world';

export function applyWorldPatches(
  blueprint: WorldBlueprint,
  operations: WorldPatchOperation[]
): { next: WorldBlueprint; changedTerrain: boolean; applied: number } {
  const next = structuredClone(blueprint);
  let changedTerrain = false;
  let applied = 0;

  for (const op of operations) {
    if (op.op === 'add_entity' && op.entity) {
      const e = op.entity;
      const safeId =
        e.id && !next.entities.some((x) => x.id === e.id)
          ? e.id
          : `mod_${Date.now().toString(36)}_${applied}`;
      next.entities.push({
        ...e,
        id: safeId,
        position: {
          x: Number.isFinite(e.position?.x) ? e.position.x : 0,
          y: Number.isFinite(e.position?.y) ? e.position.y : e.kind === 'dragon' ? 12 : 0,
          z: Number.isFinite(e.position?.z) ? e.position.z : 10,
        },
        rotationY: Number.isFinite(e.rotationY) ? e.rotationY : 0,
        scale: Number.isFinite(e.scale) ? Math.max(0.4, Math.min(3.0, e.scale)) : 1,
        collisionRadius: Number.isFinite(e.collisionRadius) ? Math.max(0, e.collisionRadius) : 1.5,
        interactable: e.interactable ?? (e.category === 'interactive' || e.category === 'vehicle' || (e.category === 'npc' && !e.hostile)),
      });
      applied++;
    } else if (op.op === 'update_entity' && op.entityId && op.changes) {
      const idx = next.entities.findIndex((e) => e.id === op.entityId);
      if (idx >= 0) {
        next.entities[idx] = { ...next.entities[idx], ...op.changes };
        applied++;
      }
    } else if (op.op === 'remove_entity' && op.entityId) {
      const before = next.entities.length;
      next.entities = next.entities.filter((e) => e.id !== op.entityId);
      if (next.entities.length !== before) applied++;
    } else if (op.op === 'update_environment' && op.environment) {
      next.lighting = { ...next.lighting, ...op.environment };
      applied++;
    } else if (op.op === 'update_terrain' && op.terrain) {
      next.terrain = { ...next.terrain, ...op.terrain };
      changedTerrain = true;
      applied++;
    } else if (op.op === 'add_quest' && op.quest) {
      next.quests.push({
        ...op.quest,
        id: op.quest.id || `quest_${Date.now().toString(36)}`,
        status: 'active',
      });
      applied++;
    }
  }

  next.updatedAt = new Date().toISOString();
  next.version += 1;
  return { next, changedTerrain, applied };
}
