import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { verifyWorldBlueprint } from './src/engine/verifier.ts';
import type {
  AgentStepReport,
  WorldBlueprint,
  WorldPatchOperation,
  WorldSize,
  WorldStyle,
} from './src/types/world.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const app = express();
app.use(express.json({ limit: '2mb' }));

// Allowed enums for validation
const WORLD_STYLES = [
  'realistic', 'cartoon', 'low-poly', 'fantasy', 'sci-fi',
  'cyberpunk', 'medieval', 'post-apocalyptic', 'pixel-3d', 'cinematic',
] as const;

const WORLD_SIZES = ['small', 'medium', 'large', 'massive'] as const;

const SIZE_UNITS: Record<WorldSize, number> = {
  small: 110,
  medium: 160,
  large: 220,
  massive: 300,
};

const GenerateRequestSchema = z.object({
  prompt: z.string().min(4).max(2000),
  style: z.enum(WORLD_STYLES).optional().default('fantasy'),
  genre: z.string().max(80).optional().default('Adventure'),
  worldSize: z.enum(WORLD_SIZES).optional().default('medium'),
  gameplay: z
    .object({
      healthEnabled: z.boolean().optional(),
      staminaEnabled: z.boolean().optional(),
      inventoryEnabled: z.boolean().optional(),
      craftingEnabled: z.boolean().optional(),
      combatEnabled: z.boolean().optional(),
      xpEnabled: z.boolean().optional(),
    })
    .optional(),
});

const ModifyRequestSchema = z.object({
  command: z.string().min(2).max(1000),
  blueprint: z.object({
    id: z.string(),
    name: z.string(),
    style: z.string(),
    worldSize: z.string(),
    terrain: z.any(),
    lighting: z.any(),
    entities: z.array(z.any()),
    quests: z.array(z.any()),
  }),
});

const DialogueRequestSchema = z.object({
  npcName: z.string().min(1).max(100),
  npcRole: z.string().min(1).max(60),
  personality: z.string().max(500).optional().default('Helpful local'),
  worldName: z.string().max(120).optional().default('The Realm'),
  worldSummary: z.string().max(500).optional().default(''),
  playerMessage: z.string().min(1).max(400),
  activeQuestTitle: z.string().max(120).optional(),
  history: z
    .array(
      z.object({
        speaker: z.enum(['player', 'npc']),
        text: z.string().max(400),
      })
    )
    .max(8)
    .optional()
    .default([]),
});

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Could not parse structured JSON from AI response.');
  }
}

async function callGeminiJson(
  systemInstruction: string,
  userPrompt: string,
  retries = 1
): Promise<Record<string, unknown>> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userPrompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
        store: false,
      });
      const text = interaction.output_text;
      if (!text) {
        throw new Error('Empty response returned from Gemini.');
      }
      const parsed = extractJsonObject(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Expected a JSON object from AI.');
      }
      return parsed as Record<string, unknown>;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini API request failed.');
}

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeBlueprintFromAI(
  raw: Record<string, unknown>,
  input: z.infer<typeof GenerateRequestSchema>
): WorldBlueprint {
  const now = new Date().toISOString();
  const sizeUnits = SIZE_UNITS[input.worldSize];
  const half = sizeUnits * 0.42;

  const rawTerrain = (raw.terrain && typeof raw.terrain === 'object'
    ? raw.terrain
    : {}) as Record<string, unknown>;
  const rawLighting = (raw.lighting && typeof raw.lighting === 'object'
    ? raw.lighting
    : {}) as Record<string, unknown>;
  const rawEntities = Array.isArray(raw.entities) ? raw.entities : [];
  const rawQuests = Array.isArray(raw.quests) ? raw.quests : [];

  const validBiomes = new Set([
    'temperate', 'alpine', 'desert', 'volcanic', 'forest',
    'cyber', 'tundra', 'wasteland', 'sky-island', 'coastal',
  ]);
  const validWeathers = new Set(['clear', 'rain', 'snow', 'fog', 'storm', 'embers']);

  const terrain = {
    seed: Math.floor(clamp(Number(rawTerrain.seed), 1, 999999, Math.floor(Math.random() * 90000) + 1000)),
    size: sizeUnits,
    maxHeight: clamp(Number(rawTerrain.maxHeight), 4, 34, 18),
    roughness: clamp(Number(rawTerrain.roughness), 0.25, 1.35, 0.8),
    waterLevel: clamp(Number(rawTerrain.waterLevel), -10, 6, 1.6),
    hasIslandFalloff: Boolean(rawTerrain.hasIslandFalloff),
    hasRiver: Boolean(rawTerrain.hasRiver),
    riverOffset: clamp(Number(rawTerrain.riverOffset), -24, 24, -2),
    primaryBiome: (validBiomes.has(String(rawTerrain.primaryBiome))
      ? String(rawTerrain.primaryBiome)
      : 'temperate') as WorldBlueprint['terrain']['primaryBiome'],
    treeDensity: clamp(Number(rawTerrain.treeDensity), 0, 1, 0.55),
    rockDensity: clamp(Number(rawTerrain.rockDensity), 0, 1, 0.45),
    grassColor: typeof rawTerrain.grassColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawTerrain.grassColor)
      ? rawTerrain.grassColor
      : '#4d7344',
    rockColor: typeof rawTerrain.rockColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawTerrain.rockColor)
      ? rawTerrain.rockColor
      : '#666b73',
    sandColor: typeof rawTerrain.sandColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawTerrain.sandColor)
      ? rawTerrain.sandColor
      : '#c2ae84',
    snowColor: typeof rawTerrain.snowColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawTerrain.snowColor)
      ? rawTerrain.snowColor
      : '#e4eaf2',
    waterColor: typeof rawTerrain.waterColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawTerrain.waterColor)
      ? rawTerrain.waterColor
      : '#28728f',
  };

  const lighting = {
    timeOfDay: clamp(Number(rawLighting.timeOfDay), 0, 23.9, 10.5),
    autoCycle: rawLighting.autoCycle !== false,
    cycleSpeed: clamp(Number(rawLighting.cycleSpeed), 0, 4, 0.6),
    weather: (validWeathers.has(String(rawLighting.weather))
      ? String(rawLighting.weather)
      : 'clear') as WorldBlueprint['lighting']['weather'],
    fogDensity: clamp(Number(rawLighting.fogDensity), 0.001, 0.025, 0.006),
    sunIntensity: clamp(Number(rawLighting.sunIntensity), 0.3, 3.2, 2.2),
    ambientTint: typeof rawLighting.ambientTint === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawLighting.ambientTint)
      ? rawLighting.ambientTint
      : '#8cb4de',
  };

  const entities: WorldBlueprint['entities'] = rawEntities
    .slice(0, 42)
    .map((e, i) => {
      const obj = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
      const pos = (obj.position && typeof obj.position === 'object'
        ? obj.position
        : {}) as Record<string, unknown>;
      const catRaw = String(obj.category || 'structure');
      const category = (['structure', 'interactive', 'npc', 'vehicle'].includes(catRaw)
        ? catRaw
        : 'structure') as WorldBlueprint['entities'][number]['category'];
      const kind = String(obj.kind || (category === 'npc' ? 'villager' : category === 'interactive' ? 'chest' : category === 'vehicle' ? 'car' : 'cottage'));
      const hostile =
        Boolean(obj.hostile) ||
        kind === 'enemy' ||
        kind === 'dragon' ||
        kind === 'golem';

      return {
        id: typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
          : `ent_${i + 1}`,
        name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.slice(0, 60) : `Object ${i + 1}`,
        category,
        kind: kind as WorldBlueprint['entities'][number]['kind'],
        position: {
          x: clamp(Number(pos.x), -half, half, (i - 4) * 6),
          y: clamp(Number(pos.y), 0, 28, kind === 'dragon' ? 12 : 0),
          z: clamp(Number(pos.z), -half, half, -10 - (i % 5) * 6),
        },
        rotationY: clamp(Number(obj.rotationY), -Math.PI * 2, Math.PI * 2, 0),
        scale: clamp(Number(obj.scale), 0.5, 2.5, 1),
        color: typeof obj.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.color) ? obj.color : undefined,
        collisionRadius: clamp(Number(obj.collisionRadius), 0, 14, category === 'structure' ? 4.2 : category === 'vehicle' ? 2.2 : 1.0),
        interactable: category === 'interactive' || category === 'vehicle' || (category === 'npc' && !hostile),
        description: typeof obj.description === 'string' ? obj.description.slice(0, 220) : undefined,
        rewardItem: typeof obj.rewardItem === 'string' ? obj.rewardItem.slice(0, 50) : undefined,
        rewardGold: obj.rewardGold != null ? clamp(Number(obj.rewardGold), 5, 1000, 60) : undefined,
        signText: typeof obj.signText === 'string' ? obj.signText.slice(0, 280) : undefined,
        personality: typeof obj.personality === 'string' ? obj.personality.slice(0, 200) : undefined,
        dialogue: Array.isArray(obj.dialogue)
          ? obj.dialogue.filter((d): d is string => typeof d === 'string').slice(0, 4)
          : undefined,
        hostile,
        health: hostile ? clamp(Number(obj.health), 25, 350, kind === 'dragon' ? 180 : 65) : undefined,
        maxHealth: hostile ? clamp(Number(obj.maxHealth ?? obj.health), 25, 350, kind === 'dragon' ? 180 : 65) : undefined,
        damage: hostile ? clamp(Number(obj.damage), 4, 30, kind === 'dragon' ? 18 : 10) : undefined,
        patrolRadius: category === 'npc' ? clamp(Number(obj.patrolRadius), 2, 22, kind === 'dragon' ? 18 : 6) : undefined,
        maxSpeed: category === 'vehicle' ? clamp(Number(obj.maxSpeed), 8, 45, 24) : undefined,
        turnRate: category === 'vehicle' ? clamp(Number(obj.turnRate), 0.8, 3.8, 2.2) : undefined,
      };
    });

  // Always guarantee at least 1 save beacon & 1 collectible if missing
  if (!entities.some((e) => e.kind === 'save_beacon')) {
    entities.push({
      id: 'save_beacon_spawn',
      name: 'Waystone Save Beacon',
      category: 'interactive',
      kind: 'save_beacon',
      position: { x: -6, y: 0, z: 22 },
      rotationY: 0,
      scale: 1,
      collisionRadius: 1.1,
      interactable: true,
      description: 'Saves your world progress locally.',
    });
  }

  const quests: WorldBlueprint['quests'] = rawQuests
    .slice(0, 5)
    .map((q, qi) => {
      const qo = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
      const rawObjs = Array.isArray(qo.objectives) ? qo.objectives : [];
      const tierRaw = String(qo.tier || 'main');
      return {
        id: typeof qo.id === 'string' && qo.id.trim()
          ? qo.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)
          : `quest_${qi + 1}`,
        title: typeof qo.title === 'string' ? qo.title.slice(0, 64) : `Quest ${qi + 1}`,
        description: typeof qo.description === 'string' ? qo.description.slice(0, 260) : 'Explore the world and complete the objective.',
        tier: (['main', 'side', 'exploration'].includes(tierRaw) ? tierRaw : 'main') as 'main' | 'side' | 'exploration',
        status: 'active',
        rewardXp: clamp(Number(qo.rewardXp), 40, 1000, 180),
        rewardGold: clamp(Number(qo.rewardGold), 20, 800, 100),
        rewardItem: typeof qo.rewardItem === 'string' ? qo.rewardItem.slice(0, 50) : undefined,
        objectives: rawObjs.slice(0, 3).map((ob, oi) => {
          const oo = (ob && typeof ob === 'object' ? ob : {}) as Record<string, unknown>;
          const typeRaw = String(oo.type || 'interact');
          const type = (['collect', 'interact', 'visit', 'defeat', 'talk'].includes(typeRaw)
            ? typeRaw
            : 'interact') as WorldBlueprint['quests'][number]['objectives'][number]['type'];
          return {
            id: `obj_${qi}_${oi}`,
            type,
            targetEntityId: typeof oo.targetEntityId === 'string' ? oo.targetEntityId : undefined,
            targetName: typeof oo.targetName === 'string' ? oo.targetName.slice(0, 80) : 'Complete objective',
            requiredCount: clamp(Number(oo.requiredCount), 1, 5, 1),
            currentCount: 0,
            completed: false,
          };
        }),
      };
    });

  const slug = String(raw.name || 'Generated World')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  return {
    schemaVersion: 1,
    id: `${slug || 'world'}-${Date.now().toString(36)}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 64) : 'Generated Realm',
    tagline: typeof raw.tagline === 'string' ? raw.tagline.slice(0, 140) : 'An AI-forged interactive 3D world.',
    description: typeof raw.description === 'string' ? raw.description.slice(0, 480) : input.prompt,
    originalPrompt: input.prompt,
    genre: input.genre,
    style: input.style as WorldStyle,
    worldSize: input.worldSize,
    terrain,
    lighting,
    spawn: { x: 0, y: 6, z: 26 },
    roads: [
      { from: { x: 0, y: 0, z: 26 }, to: { x: 0, y: 0, z: -18 }, width: 4.2 },
    ],
    entities,
    quests,
    gameplay: {
      healthEnabled: input.gameplay?.healthEnabled ?? true,
      staminaEnabled: input.gameplay?.staminaEnabled ?? true,
      inventoryEnabled: input.gameplay?.inventoryEnabled ?? true,
      craftingEnabled: input.gameplay?.craftingEnabled ?? true,
      combatEnabled: input.gameplay?.combatEnabled ?? true,
      xpEnabled: input.gameplay?.xpEnabled ?? true,
      gravity: 24,
      moveSpeed: 9.5,
      sprintMultiplier: 1.72,
      jumpForce: 10.6,
    },
    sound: {
      ambience:
        lighting.weather === 'rain' || lighting.weather === 'storm'
          ? 'rain'
          : terrain.primaryBiome === 'cyber'
            ? 'cyber'
            : terrain.primaryBiome === 'desert' || terrain.primaryBiome === 'wasteland'
              ? 'wind'
              : 'forest',
      musicMood: input.style === 'cyberpunk' || input.style === 'sci-fi' ? 'synth' : 'heroic',
    },
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, aiConfigured: Boolean(ai) });
});

app.post('/api/generate-world', async (req: Request, res: Response) => {
  const parsed = GenerateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid world generation request.', details: parsed.error.flatten() });
    return;
  }

  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const input = parsed.data;
  const sizeUnits = SIZE_UNITS[input.worldSize];
  const half = Math.round(sizeUnits * 0.36);

  const systemPrompt = `You are WorldForge AI's multi-agent world synthesis pipeline (World Architect, Environment Generator, Gameplay Designer, Character Intelligence).
Generate a single valid JSON object representing a complete, playable 3D world blueprint.

STRICT ALLOWED VALUES:
- terrain.primaryBiome: "temperate" | "alpine" | "desert" | "volcanic" | "forest" | "cyber" | "tundra" | "wasteland" | "sky-island" | "coastal"
- lighting.weather: "clear" | "rain" | "snow" | "fog" | "storm" | "embers"
- entity.category & entity.kind:
  * "structure": "castle" | "cottage" | "tower" | "ruins" | "cave_entrance" | "bridge" | "market_stall" | "watchtower" | "scifi_dome" | "skyscraper" | "temple" | "well" | "wall_segment" | "windmill"
  * "interactive": "chest" | "door" | "sign" | "switch" | "portal" | "campfire" | "collectible" | "save_beacon" | "crystal"
  * "npc": "villager" | "merchant" | "guard" | "quest_giver" | "companion" | "enemy" | "animal" | "dragon" | "golem"
  * "vehicle": "car" | "motorcycle" | "boat" | "aircraft" | "spaceship" (ONLY include vehicles if fitting the prompt!)
- quest.objectives[].type: "collect" | "interact" | "visit" | "defeat" | "talk"

DESIGN RULES:
- Player spawns at (0, 6, 26). Place key welcoming landmark/NPC within view around z=8..20.
- Keep all entity positions (x, z) inside [-${half}, ${half}] and spaced out so structures do not overlap.
- Use 16 to 26 varied entities: 5-8 structures, 5-7 interactive objects (chests, crystals, sign, campfire, portal/switch, door), 4-6 NPCs (including quest_giver, merchant/villager, and 1-2 hostile enemies or boss dragon/golem), plus 0-2 vehicles if appropriate.
- Include 2-3 achievable quests whose objectives reference EXACT entity "id" values you defined in "entities" (or omit targetEntityId for "collect" crystal objectives).
- Return JSON ONLY with keys: name, tagline, description, terrain, lighting, entities, quests.`;

  try {
    const raw = await callGeminiJson(
      systemPrompt,
      `User prompt: "${input.prompt}"
Preferred visual style: ${input.style}
Genre: ${input.genre}
World size: ${input.worldSize} (${sizeUnits}x${sizeUnits} units)

Build the JSON blueprint now.`
    );

    const draftBlueprint = sanitizeBlueprintFromAI(raw, input);
    const { blueprint, report } = verifyWorldBlueprint(draftBlueprint, true);

    const agents: AgentStepReport[] = [
      {
        agent: 'World Architect',
        status: 'done',
        summary: `Designed "${blueprint.name}" (${blueprint.terrain.primaryBiome} biome, ${blueprint.worldSize} ${blueprint.terrain.size}×${blueprint.terrain.size} map, ${blueprint.lighting.weather} weather).`,
      },
      {
        agent: 'Environment Generator',
        status: 'done',
        summary: `Placed ${report.stats.structures} structures, ${report.stats.interactives} interactive objects, and ${report.stats.vehicles} vehicle(s).`,
      },
      {
        agent: 'Gameplay Designer',
        status: 'done',
        summary: `Created ${report.stats.quests} achievable quest(s) with linked rewards and progression.`,
      },
      {
        agent: 'Character Intelligence',
        status: 'done',
        summary: `Populated ${report.stats.npcs} NPCs/creatures with roles, personalities, and dialogue hooks.`,
      },
      {
        agent: 'World Verification',
        status: report.issues.some((i) => i.repaired) ? 'repaired' : 'done',
        summary: report.issues.length
          ? `Verified blueprint (score ${report.score}/100); auto-repaired ${report.issues.filter((i) => i.repaired).length} issue(s).`
          : `Verified blueprint (score ${report.score}/100) — all spawns, bounds, and quest links valid.`,
      },
    ];

    res.json({ blueprint, agents, verification: report });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'World generation failed.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/modify-world', async (req: Request, res: Response) => {
  const parsed = ModifyRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid modification request.' });
    return;
  }
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const { command, blueprint } = parsed.data;
  const compactEntities = blueprint.entities.slice(0, 40).map((e) => ({
    id: e.id,
    name: e.name,
    category: e.category,
    kind: e.kind,
    position: e.position,
  }));

  const systemPrompt = `You are WorldForge AI's live scene modifier.
Convert the user's command into structured JSON patch operations that preserve ALL existing content unless removal is explicitly requested.

Allowed entity kinds:
- structure: "castle" | "cottage" | "tower" | "ruins" | "cave_entrance" | "bridge" | "market_stall" | "watchtower" | "scifi_dome" | "skyscraper" | "temple" | "well" | "wall_segment" | "windmill"
- interactive: "chest" | "door" | "sign" | "switch" | "portal" | "campfire" | "collectible" | "save_beacon" | "crystal"
- npc: "villager" | "merchant" | "guard" | "quest_giver" | "companion" | "enemy" | "animal" | "dragon" | "golem"
- vehicle: "car" | "motorcycle" | "boat" | "aircraft" | "spaceship"

Allowed ops:
- { "op": "add_entity", "entity": { id, name, category, kind, position: {x,y,z}, rotationY, scale, collisionRadius, hostile?, health?, maxHealth?, damage?, dialogue?, personality?, interactable?, rewardItem?, rewardGold? } }
- { "op": "update_entity", "entityId": "...", "changes": { ... } }
- { "op": "remove_entity", "entityId": "..." }
- { "op": "update_environment", "environment": { timeOfDay?, weather?, fogDensity?, sunIntensity?, ambientTint? } }
- { "op": "update_terrain", "terrain": { hasRiver?, treeDensity?, rockDensity?, grassColor?, rockColor?, waterColor? } }
- { "op": "add_quest", "quest": { id, title, description, tier, rewardXp, rewardGold, status: "active", objectives: [...] } }

Keep added positions within [-65, 65].
If user asks to add many entities (e.g. "20 villagers"), cap to at most 12 neat spaced entities so framerate remains smooth.
Return JSON ONLY: { "summary": "brief human summary", "operations": [ ... ] }`;

  try {
    const raw = await callGeminiJson(
      systemPrompt,
      `Current world: "${blueprint.name}" (style: ${blueprint.style})
Current lighting: ${JSON.stringify(blueprint.lighting)}
Existing entities (${blueprint.entities.length}): ${JSON.stringify(compactEntities)}

User modification command: "${command}"`
    );

    const ops = Array.isArray(raw.operations)
      ? (raw.operations.slice(0, 18) as WorldPatchOperation[])
      : [];
    const summary =
      typeof raw.summary === 'string' && raw.summary.trim()
        ? raw.summary.slice(0, 220)
        : `Applied ${ops.length} modification(s) to the world.`;

    res.json({ summary, operations: ops });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'World modification failed.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/npc-dialogue', async (req: Request, res: Response) => {
  const parsed = DialogueRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid dialogue request.' });
    return;
  }
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server.',
    });
    return;
  }

  const d = parsed.data;
  const historyText = d.history
    .map((h) => `${h.speaker === 'player' ? 'Player' : d.npcName}: ${h.text}`)
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `${historyText ? `Recent conversation:\n${historyText}\n\n` : ''}Player says: "${d.playerMessage}"`,
      system_instruction: `You are ${d.npcName}, a ${d.npcRole} in the 3D game world "${d.worldName}".
Personality: ${d.personality}.
World context: ${d.worldSummary}.
${d.activeQuestTitle ? `Active quest context: ${d.activeQuestTitle}.` : ''}
Respond in-character in 1-3 concise, lively sentences. Never break character or mention AI/APIs.`,
      generation_config: {
        thinking_level: 'minimal',
      },
      store: false,
    });
    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'NPC returned an empty reply.' });
      return;
    }
    res.json({ reply });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Dialogue generation failed.';
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WorldForge AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WorldForge AI server:', err);
  process.exit(1);
});
