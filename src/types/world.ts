export type WorldStyle =
  | 'realistic'
  | 'cartoon'
  | 'low-poly'
  | 'fantasy'
  | 'sci-fi'
  | 'cyberpunk'
  | 'medieval'
  | 'post-apocalyptic'
  | 'pixel-3d'
  | 'cinematic';

export type WorldSize = 'small' | 'medium' | 'large' | 'massive';

export type WeatherType = 'clear' | 'rain' | 'snow' | 'fog' | 'storm' | 'embers';

export type BiomeType =
  | 'temperate'
  | 'alpine'
  | 'desert'
  | 'volcanic'
  | 'forest'
  | 'cyber'
  | 'tundra'
  | 'wasteland'
  | 'sky-island'
  | 'coastal';

export type StructureKind =
  | 'castle'
  | 'cottage'
  | 'tower'
  | 'ruins'
  | 'cave_entrance'
  | 'bridge'
  | 'market_stall'
  | 'watchtower'
  | 'scifi_dome'
  | 'skyscraper'
  | 'temple'
  | 'well'
  | 'wall_segment'
  | 'windmill';

export type InteractiveKind =
  | 'chest'
  | 'door'
  | 'sign'
  | 'switch'
  | 'portal'
  | 'campfire'
  | 'collectible'
  | 'save_beacon'
  | 'crystal';

export type NpcRole =
  | 'villager'
  | 'merchant'
  | 'guard'
  | 'quest_giver'
  | 'companion'
  | 'enemy'
  | 'animal'
  | 'dragon'
  | 'golem';

export type VehicleKind = 'car' | 'motorcycle' | 'boat' | 'aircraft' | 'spaceship';

export type EntityCategory = 'structure' | 'interactive' | 'npc' | 'vehicle';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TerrainConfig {
  seed: number;
  size: number; // playable width/depth in world units
  maxHeight: number;
  roughness: number;
  waterLevel: number;
  hasIslandFalloff: boolean;
  hasRiver: boolean;
  riverOffset: number;
  primaryBiome: BiomeType;
  treeDensity: number; // 0..1
  rockDensity: number; // 0..1
  grassColor: string;
  rockColor: string;
  sandColor: string;
  snowColor: string;
  waterColor: string;
  sculptDeltas?: Record<string, number>; // optional grid deltas "ix,iz" -> height delta
}

export interface LightingConfig {
  timeOfDay: number; // 0..24
  autoCycle: boolean;
  cycleSpeed: number; // hours per minute
  weather: WeatherType;
  fogDensity: number;
  sunIntensity: number;
  ambientTint: string;
}

export interface WorldEntity {
  id: string;
  name: string;
  category: EntityCategory;
  kind: StructureKind | InteractiveKind | NpcRole | VehicleKind;
  position: Vec3;
  rotationY: number;
  scale: number;
  color?: string;
  collisionRadius: number;
  interactable?: boolean;
  description?: string;
  // Interactive state
  opened?: boolean;
  activated?: boolean;
  collected?: boolean;
  rewardItem?: string;
  rewardGold?: number;
  signText?: string;
  portalTarget?: Vec3;
  // NPC & Enemy fields
  personality?: string;
  dialogue?: string[];
  questId?: string;
  health?: number;
  maxHealth?: number;
  damage?: number;
  patrolRadius?: number;
  hostile?: boolean;
  defeated?: boolean;
  shopItems?: { name: string; price: number; type: 'potion' | 'gear' | 'resource' }[];
  // Vehicle fields
  maxSpeed?: number;
  turnRate?: number;
}

export interface QuestObjective {
  id: string;
  type: 'collect' | 'interact' | 'visit' | 'defeat' | 'talk';
  targetEntityId?: string;
  targetName: string;
  targetPosition?: Vec3;
  requiredCount: number;
  currentCount: number;
  completed: boolean;
}

export interface WorldQuest {
  id: string;
  title: string;
  description: string;
  tier: 'main' | 'side' | 'exploration';
  giverNpcId?: string;
  objectives: QuestObjective[];
  rewardXp: number;
  rewardGold: number;
  rewardItem?: string;
  status: 'available' | 'active' | 'completed';
}

export interface GameplayConfig {
  healthEnabled: boolean;
  staminaEnabled: boolean;
  inventoryEnabled: boolean;
  craftingEnabled: boolean;
  combatEnabled: boolean;
  xpEnabled: boolean;
  gravity: number;
  moveSpeed: number;
  sprintMultiplier: number;
  jumpForce: number;
}

export interface SoundConfig {
  ambience: 'wind' | 'forest' | 'rain' | 'cyber' | 'ocean' | 'cavern';
  musicMood: 'heroic' | 'mysterious' | 'calm' | 'tense' | 'synth';
}

export interface PlayerState {
  position: Vec3;
  rotationY: number;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  gold: number;
  xp: number;
  level: number;
  inventory: InventoryItem[];
  equippedTool: string;
  flashlightOn: boolean;
  cameraMode: 'third' | 'first';
  activeVehicleId: string | null;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: 'resource' | 'relic' | 'potion' | 'gear' | 'currency';
  quantity: number;
  description: string;
}

export interface CraftingRecipe {
  id: string;
  name: string;
  outputItem: InventoryItem;
  ingredients: { name: string; quantity: number }[];
}

export interface WorldBlueprint {
  schemaVersion: 1;
  id: string;
  name: string;
  tagline: string;
  description: string;
  originalPrompt: string;
  genre: string;
  style: WorldStyle;
  worldSize: WorldSize;
  terrain: TerrainConfig;
  lighting: LightingConfig;
  spawn: Vec3;
  roads: { from: Vec3; to: Vec3; width: number }[];
  entities: WorldEntity[];
  quests: WorldQuest[];
  gameplay: GameplayConfig;
  sound: SoundConfig;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface WorldVersionSnapshot {
  id: string;
  label: string;
  timestamp: string;
  blueprint: WorldBlueprint;
}

export interface SavedWorldProject {
  id: string;
  blueprint: WorldBlueprint;
  playerState: PlayerState;
  history: WorldVersionSnapshot[];
  modificationLog: string[];
  lastPlayedAt: string;
}

export interface AgentStepReport {
  agent:
    | 'World Architect'
    | 'Environment Generator'
    | 'Gameplay Designer'
    | 'Character Intelligence'
    | 'World Verification';
  status: 'pending' | 'running' | 'done' | 'repaired' | 'error';
  summary: string;
}

export interface VerificationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category:
    | 'spawn'
    | 'bounds'
    | 'collision'
    | 'quest'
    | 'entity'
    | 'performance';
  message: string;
  entityId?: string;
  repairable: boolean;
  repaired?: boolean;
}

export interface VerificationReport {
  timestamp: string;
  passed: boolean;
  score: number;
  issues: VerificationIssue[];
  stats: {
    entities: number;
    structures: number;
    npcs: number;
    interactives: number;
    vehicles: number;
    quests: number;
    drawEstimate: number;
  };
}

export interface WorldPatchOperation {
  op:
    | 'add_entity'
    | 'update_entity'
    | 'remove_entity'
    | 'update_environment'
    | 'add_quest'
    | 'update_terrain';
  entity?: WorldEntity;
  entityId?: string;
  changes?: Partial<WorldEntity>;
  environment?: Partial<LightingConfig>;
  terrain?: Partial<TerrainConfig>;
  quest?: WorldQuest;
}

export interface MultiplayerSessionConfig {
  enabled: boolean;
  serverUrl: string;
  roomCode: string;
  playerName: string;
  status: 'offline_singleplayer' | 'awaiting_server';
}

export interface AudioSettings {
  master: number;
  ambience: number;
  sfx: number;
  music: number;
  muted: boolean;
}

export interface GraphicsSettings {
  quality: 'low' | 'medium' | 'high';
  shadows: boolean;
  vegetationScale: number;
  mouseSensitivity: number;
  invertY: boolean;
}

export type AppRoute =
  | 'home'
  | 'create'
  | 'worlds'
  | 'play'
  | 'editor'
  | 'assets'
  | 'settings';
