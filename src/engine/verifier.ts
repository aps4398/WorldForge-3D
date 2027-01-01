import { getTerrainHeight } from './noise';
import {
  VerificationIssue,
  VerificationReport,
  WorldBlueprint,
} from '../types/world';

const ALLOWED_STRUCTURES = new Set([
  'castle', 'cottage', 'tower', 'ruins', 'cave_entrance', 'bridge',
  'market_stall', 'watchtower', 'scifi_dome', 'skyscraper', 'temple',
  'well', 'wall_segment', 'windmill',
]);
const ALLOWED_INTERACTIVES = new Set([
  'chest', 'door', 'sign', 'switch', 'portal', 'campfire',
  'collectible', 'save_beacon', 'crystal',
]);
const ALLOWED_NPCS = new Set([
  'villager', 'merchant', 'guard', 'quest_giver', 'companion',
  'enemy', 'animal', 'dragon', 'golem',
]);
const ALLOWED_VEHICLES = new Set([
  'car', 'motorcycle', 'boat', 'aircraft', 'spaceship',
]);

export function verifyWorldBlueprint(
  blueprint: WorldBlueprint,
  autoRepair = false
): { report: VerificationReport; blueprint: WorldBlueprint } {
  const next = autoRepair ? structuredClone(blueprint) : blueprint;
  const issues: VerificationIssue[] = [];
  const half = next.terrain.size * 0.46;

  // 1. Check spawn safety
  const spawnGround = getTerrainHeight(next.spawn.x, next.spawn.z, next.terrain);
  if (spawnGround < next.terrain.waterLevel + 0.5) {
    issues.push({
      id: 'spawn_water',
      severity: 'error',
      category: 'spawn',
      message: `Player spawn (${next.spawn.x.toFixed(0)}, ${next.spawn.z.toFixed(0)}) is submerged or too close to water level.`,
      repairable: true,
    });
    if (autoRepair) {
      next.spawn.x = 0;
      next.spawn.z = 26;
      next.spawn.y = Math.max(
        getTerrainHeight(0, 26, next.terrain) + 2.5,
        next.terrain.waterLevel + 4
      );
      issues[issues.length - 1].repaired = true;
    }
  } else if (next.spawn.y < spawnGround) {
    issues.push({
      id: 'spawn_below_ground',
      severity: 'warning',
      category: 'spawn',
      message: 'Player spawn Y was below terrain height.',
      repairable: true,
    });
    if (autoRepair) {
      next.spawn.y = spawnGround + 1.5;
      issues[issues.length - 1].repaired = true;
    }
  }

  // 2. Validate entities (bounds, asset kind, collisions)
  const entityIds = new Set<string>();
  next.entities.forEach((entity, idx) => {
    if (!entity.id || entityIds.has(entity.id)) {
      const msg = `Duplicate or missing entity ID at index ${idx} (${entity.name}).`;
      issues.push({
        id: `dup_${idx}`,
        severity: 'error',
        category: 'entity',
        message: msg,
        repairable: true,
      });
      if (autoRepair) {
        entity.id = `entity_${Date.now()}_${idx}`;
        issues[issues.length - 1].repaired = true;
      }
    }
    entityIds.add(entity.id);

    // Kind validity
    const valid =
      (entity.category === 'structure' && ALLOWED_STRUCTURES.has(entity.kind)) ||
      (entity.category === 'interactive' && ALLOWED_INTERACTIVES.has(entity.kind)) ||
      (entity.category === 'npc' && ALLOWED_NPCS.has(entity.kind)) ||
      (entity.category === 'vehicle' && ALLOWED_VEHICLES.has(entity.kind));

    if (!valid) {
      issues.push({
        id: `kind_${entity.id}`,
        severity: 'warning',
        category: 'entity',
        entityId: entity.id,
        message: `Unknown asset kind "${entity.kind}" for "${entity.name}".`,
        repairable: true,
      });
      if (autoRepair) {
        if (entity.category === 'structure') entity.kind = 'cottage';
        else if (entity.category === 'interactive') entity.kind = 'chest';
        else if (entity.category === 'npc') entity.kind = 'villager';
        else entity.kind = 'car';
        issues[issues.length - 1].repaired = true;
      }
    }

    // Bounds check
    if (Math.abs(entity.position.x) > half || Math.abs(entity.position.z) > half) {
      issues.push({
        id: `bounds_${entity.id}`,
        severity: 'warning',
        category: 'bounds',
        entityId: entity.id,
        message: `"${entity.name}" sits near or outside the playable perimeter.`,
        repairable: true,
      });
      if (autoRepair) {
        entity.position.x = Math.max(-half, Math.min(half, entity.position.x));
        entity.position.z = Math.max(-half, Math.min(half, entity.position.z));
        issues[issues.length - 1].repaired = true;
      }
    }

    // Negative / absurd scale check
    if (!Number.isFinite(entity.scale) || entity.scale < 0.25 || entity.scale > 4.0) {
      issues.push({
        id: `scale_${entity.id}`,
        severity: 'warning',
        category: 'entity',
        entityId: entity.id,
        message: `"${entity.name}" has an unusual scale (${entity.scale}).`,
        repairable: true,
      });
      if (autoRepair) {
        entity.scale = Math.max(0.5, Math.min(3.0, Number.isFinite(entity.scale) ? entity.scale : 1));
        issues[issues.length - 1].repaired = true;
      }
    }

    // Negative collision radius
    if (!Number.isFinite(entity.collisionRadius) || entity.collisionRadius < 0) {
      issues.push({
        id: `col_${entity.id}`,
        severity: 'warning',
        category: 'collision',
        entityId: entity.id,
        message: `"${entity.name}" has an invalid collision radius.`,
        repairable: true,
      });
      if (autoRepair) {
        entity.collisionRadius = 1.0;
        issues[issues.length - 1].repaired = true;
      }
    }
  });

  // 3. Validate quest reachability & entity references
  next.quests.forEach((quest) => {
    quest.objectives.forEach((obj) => {
      if (obj.targetEntityId && !entityIds.has(obj.targetEntityId)) {
        issues.push({
          id: `quest_ref_${quest.id}_${obj.id}`,
          severity: 'error',
          category: 'quest',
          message: `Quest "${quest.title}" references missing entity "${obj.targetEntityId}".`,
          repairable: true,
        });
        if (autoRepair) {
          if (obj.type === 'defeat') {
            const fallbackEnemy = next.entities.find((e) => e.category === 'npc' && e.hostile);
            obj.targetEntityId = fallbackEnemy?.id;
          } else if (obj.type === 'talk') {
            const fallbackNpc = next.entities.find((e) => e.category === 'npc' && !e.hostile);
            obj.targetEntityId = fallbackNpc?.id;
          } else {
            const fallbackInt = next.entities.find((e) => e.category === 'interactive');
            obj.targetEntityId = fallbackInt?.id;
          }
          if (!obj.targetEntityId) {
            obj.type = 'visit';
            obj.targetPosition = { x: 0, y: 0, z: 0 };
          }
          issues[issues.length - 1].repaired = true;
        }
      }
    });
  });

  // 4. Performance check
  const drawEstimate =
    next.entities.length * 6 +
    Math.round(next.terrain.treeDensity * 8) +
    Math.round(next.terrain.rockDensity * 4) +
    12;

  if (next.entities.length > 95) {
    issues.push({
      id: 'perf_entities',
      severity: 'info',
      category: 'performance',
      message: `High entity count (${next.entities.length}). Consider lowering graphics quality on mobile devices.`,
      repairable: false,
    });
  }

  const structures = next.entities.filter((e) => e.category === 'structure').length;
  const npcs = next.entities.filter((e) => e.category === 'npc').length;
  const interactives = next.entities.filter((e) => e.category === 'interactive').length;
  const vehicles = next.entities.filter((e) => e.category === 'vehicle').length;

  const errorCount = issues.filter((i) => i.severity === 'error' && !i.repaired).length;
  const warningCount = issues.filter((i) => i.severity === 'warning' && !i.repaired).length;
  const score = Math.max(0, 100 - errorCount * 22 - warningCount * 6);

  return {
    blueprint: next,
    report: {
      timestamp: new Date().toISOString(),
      passed: errorCount === 0,
      score,
      issues,
      stats: {
        entities: next.entities.length,
        structures,
        npcs,
        interactives,
        vehicles,
        quests: next.quests.length,
        drawEstimate,
      },
    },
  };
}
