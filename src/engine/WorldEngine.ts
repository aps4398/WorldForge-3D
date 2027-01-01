import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  GraphicsSettings,
  PlayerState,
  Vec3,
  WorldBlueprint,
  WorldEntity,
} from '../types/world';
import {
  getRiverCenterZ,
  getSeededRandom,
  getTerrainHeight,
  getTerrainSlope,
} from './noise';
import { createProceduralTexturePack, ProceduralTexturePack } from './textures';
import {
  buildEntityModel,
  buildPlayerAvatar,
  BuiltEntityRef,
} from './modelFactory';
import { soundEngine } from './audio';

export type EngineMode = 'preview' | 'play' | 'editor';

export interface EngineCallbacks {
  onInteractPrompt?: (entity: WorldEntity | null, label: string) => void;
  onInteract?: (entity: WorldEntity) => void;
  onPlayerHudUpdate?: (snapshot: {
    health: number;
    maxHealth: number;
    stamina: number;
    maxStamina: number;
    position: Vec3;
    fps: number;
    timeOfDay: number;
    activeVehicle: string | null;
    inWater: boolean;
  }) => void;
  onEnemyHit?: (entity: WorldEntity, defeated: boolean) => void;
  onPlayerDamaged?: (amount: number, nextHealth: number) => void;
  onSelectEntity?: (entityId: string | null) => void;
  onTerrainSculpt?: (ix: number, iz: number, delta: number) => void;
  onPlaceAt?: (pos: Vec3) => void;
  onQuestVisit?: (pos: Vec3) => void;
  onPausedToggle?: () => void;
}

export interface MobileInputState {
  moveX: number;
  moveZ: number;
  sprinting: boolean;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _colorC = new THREE.Color();
const _dummy = new THREE.Object3D();

export class WorldEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTexturePack;
  private isSoftwareGl: boolean;
  private callbacks: EngineCallbacks;
  private mode: EngineMode;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private flashLight: THREE.SpotLight;
  private flashTarget: THREE.Object3D;
  private sunOrb: THREE.Mesh;
  private moonOrb: THREE.Mesh;
  private starPoints: THREE.Points;

  private worldGroup = new THREE.Group();
  private entityGroup = new THREE.Group();
  private foliageGroup = new THREE.Group();
  private terrainMesh: THREE.Mesh | null = null;
  private waterMesh: THREE.Mesh | null = null;
  private weatherPoints: THREE.Points | null = null;
  private selectionBox: THREE.BoxHelper | null = null;

  private blueprint: WorldBlueprint;
  private graphics: GraphicsSettings;
  private entityRefs = new Map<string, BuiltEntityRef>();

  private avatar: ReturnType<typeof buildPlayerAvatar>;
  private playerState: PlayerState;
  private velY = 0;
  private grounded = true;
  private walkPhase = 0;
  private footstepTimer = 0;
  private attackTimer = 0;
  private attackCooldown = 0;
  private enemyCooldowns = new Map<string, number>();
  private vehicleSpeed = 0;

  // Camera orbit / look state
  private yaw = 0;
  private pitch = 0.28;
  private editorTarget = new THREE.Vector3(0, 6, 8);
  private editorDist = 66;
  private editorYaw = 0.42;
  private editorPitch = 0.56;
  private camDragging = false;
  private dragButton = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerDownPos = { x: 0, y: 0 };

  // Input state
  private keys = new Set<string>();
  private mobileInput: MobileInputState = { moveX: 0, moveZ: 0, sprinting: false };
  private raycaster = new THREE.Raycaster();
  private editorTool: 'select' | 'raise' | 'lower' | 'place' = 'select';
  private selectedEntityId: string | null = null;

  // Loop & perf
  private frameId = 0;
  private disposed = false;
  private paused = false;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private hudTimer = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private nearestInteractable: WorldEntity | null = null;

  constructor(
    container: HTMLElement,
    blueprint: WorldBlueprint,
    playerState: PlayerState,
    mode: EngineMode,
    graphics: GraphicsSettings,
    callbacks: EngineCallbacks = {}
  ) {
    this.container = container;
    this.blueprint = structuredClone(blueprint);
    this.playerState = structuredClone(playerState);
    this.mode = mode;
    this.graphics = graphics;
    this.callbacks = callbacks;

    // Detect software WebGL safely via renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param) || '');
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const capRatio = this.isSoftwareGl ? 1 : graphics.quality === 'high' ? 2 : graphics.quality === 'medium' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, capRatio));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && graphics.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#7ca3c7');
    this.scene.fog = new THREE.FogExp2('#88afc9', blueprint.lighting.fogDensity);

    // Mandatory studio environment reflection map via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(60, w / Math.max(1, h), 0.25, 750);

    // 3-point outdoor lighting rig
    this.hemiLight = new THREE.HemisphereLight('#a8cce8', '#4f4634', 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff0cf', blueprint.lighting.sunIntensity);
    this.sunLight.position.set(55, 75, 35);
    this.sunLight.castShadow = !this.isSoftwareGl && graphics.shadows;
    this.sunLight.shadow.mapSize.width = graphics.quality === 'high' ? 2048 : 1024;
    this.sunLight.shadow.mapSize.height = graphics.quality === 'high' ? 2048 : 1024;
    const sd = 85;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#8ab8e8', 0.45);
    this.rimLight.position.set(-45, 32, -55);
    this.scene.add(this.rimLight);

    // Sun & Moon orbs
    this.sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(7.5, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#fff2c2', fog: false })
    );
    this.scene.add(this.sunOrb);

    this.moonOrb = new THREE.Mesh(
      new THREE.SphereGeometry(5.2, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#d7e2f5', fog: false })
    );
    this.scene.add(this.moonOrb);

    // Starfield
    const starCount = 520;
    const starPos = new Float32Array(starCount * 3);
    const rng = getSeededRandom(42);
    for (let i = 0; i < starCount; i++) {
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(0.12 + rng() * 0.88);
      const r = 340;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r;
      starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#e6eefc', size: 1.5, fog: false, transparent: true, opacity: 0 })
    );
    this.scene.add(this.starPoints);

    // Flashlight for dark caves & night
    this.flashLight = new THREE.SpotLight('#fff0c9', 0, 34, Math.PI / 5, 0.55, 1.3);
    this.flashTarget = new THREE.Object3D();
    this.scene.add(this.flashLight);
    this.scene.add(this.flashTarget);
    this.flashLight.target = this.flashTarget;

    this.textures = createProceduralTexturePack(this.renderer);
    this.avatar = buildPlayerAvatar(this.textures);
    this.scene.add(this.avatar.group);

    this.scene.add(this.worldGroup);
    this.scene.add(this.foliageGroup);
    this.scene.add(this.entityGroup);

    this.rebuildWorld(this.blueprint, true);
    this.bindEvents();

    // Place camera nicely right away
    this.yaw = Math.PI;
    this.updateCamera(1);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.clock.start();
    this.tick();
  }

  public setMode(mode: EngineMode) {
    this.mode = mode;
    if (mode !== 'editor' && this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox = null;
    }
    this.avatar.group.visible =
      mode !== 'preview' &&
      !(mode === 'play' && this.playerState.cameraMode === 'first') &&
      !this.playerState.activeVehicleId;
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
  }

  public setEditorTool(tool: 'select' | 'raise' | 'lower' | 'place') {
    this.editorTool = tool;
  }

  public setSelectedEntity(entityId: string | null) {
    this.selectedEntityId = entityId;
    if (this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox = null;
    }
    if (entityId) {
      const ref = this.entityRefs.get(entityId);
      if (ref) {
        this.selectionBox = new THREE.BoxHelper(ref.group, 0xf5b351);
        this.scene.add(this.selectionBox);
      }
    }
  }

  public setMobileInput(input: Partial<MobileInputState>) {
    this.mobileInput = { ...this.mobileInput, ...input };
  }

  public triggerJump() {
    if (this.mode !== 'play' || this.paused) return;
    if (this.grounded && !this.playerState.activeVehicleId) {
      this.velY = this.blueprint.gameplay.jumpForce;
      this.grounded = false;
      soundEngine.playJump();
    }
  }

  public triggerInteract() {
    if (this.mode !== 'play' || this.paused) return;
    if (this.playerState.activeVehicleId) {
      this.playerState.activeVehicleId = null;
      this.vehicleSpeed = 0;
      this.avatar.group.visible = this.playerState.cameraMode !== 'first';
      return;
    }
    if (this.nearestInteractable) {
      this.callbacks.onInteract?.(this.nearestInteractable);
    }
  }

  public triggerAttack() {
    if (this.mode !== 'play' || this.paused || !this.blueprint.gameplay.combatEnabled) return;
    if (this.attackCooldown > 0 || this.playerState.activeVehicleId) return;
    this.attackTimer = 0.28;
    this.attackCooldown = 0.45;
    if (this.blueprint.gameplay.staminaEnabled) {
      this.playerState.stamina = Math.max(0, this.playerState.stamina - 8);
    }

    let hitAny = false;
    const range = 5.4;
    const px = this.playerState.position.x;
    const pz = this.playerState.position.z;

    this.entityRefs.forEach((ref) => {
      const e = ref.entity;
      if (!e.hostile || e.defeated) return;
      const dist = Math.hypot(ref.group.position.x - px, ref.group.position.z - pz);
      const yDiff = Math.abs(ref.group.position.y - this.playerState.position.y);
      const maxDist = e.kind === 'dragon' ? 9.5 : range;
      const maxY = e.kind === 'dragon' ? 14 : 4.5;
      if (dist <= maxDist && yDiff <= maxY) {
        hitAny = true;
        const hasBlade = this.playerState.inventory.some((i) => i.name === 'Runeforged Blade');
        const dmg = hasBlade ? 36 : 24;
        e.health = Math.max(0, (e.health ?? 60) - dmg);
        // Flash hit tint briefly
        ref.group.position.y += 0.25;
        if (e.health <= 0) {
          e.defeated = true;
          ref.group.visible = false;
          this.callbacks.onEnemyHit?.(e, true);
        } else {
          this.callbacks.onEnemyHit?.(e, false);
        }
      }
    });
    soundEngine.playAttack(hitAny);
  }

  public toggleCameraMode(): 'third' | 'first' {
    this.playerState.cameraMode = this.playerState.cameraMode === 'third' ? 'first' : 'third';
    this.avatar.group.visible =
      this.mode === 'play' &&
      this.playerState.cameraMode === 'third' &&
      !this.playerState.activeVehicleId;
    return this.playerState.cameraMode;
  }

  public toggleFlashlight(): boolean {
    this.playerState.flashlightOn = !this.playerState.flashlightOn;
    return this.playerState.flashlightOn;
  }

  public setLighting(patch: Partial<WorldBlueprint['lighting']>) {
    this.blueprint.lighting = { ...this.blueprint.lighting, ...patch };
    this.rebuildWeather();
    this.applyAtmosphere();
  }

  public getPlayerState(): PlayerState {
    return structuredClone(this.playerState);
  }

  public updatePlayerStats(patch: Partial<PlayerState>) {
    this.playerState = { ...this.playerState, ...patch };
  }

  public teleportPlayer(pos: Vec3) {
    const gy = getTerrainHeight(pos.x, pos.z, this.blueprint.terrain);
    this.playerState.position = {
      x: pos.x,
      y: Math.max(pos.y, gy + 0.5),
      z: pos.z,
    };
    this.velY = 0;
  }

  public enterVehicle(entityId: string) {
    this.playerState.activeVehicleId = entityId;
    this.vehicleSpeed = 0;
    this.avatar.group.visible = false;
  }

  public syncEntityState(entity: WorldEntity) {
    const ref = this.entityRefs.get(entity.id);
    if (!ref) {
      this.addEntityMesh(entity);
      return;
    }
    ref.entity = entity;
    ref.baseX = entity.position.x;
    ref.baseZ = entity.position.z;
    const gy = getTerrainHeight(entity.position.x, entity.position.z, this.blueprint.terrain);
    const targetY =
      entity.kind === 'dragon'
        ? Math.max(gy + 8, entity.position.y || 12)
        : entity.kind === 'boat'
          ? Math.max(this.blueprint.terrain.waterLevel + 0.08, gy)
          : entity.kind === 'bridge'
            ? this.blueprint.terrain.waterLevel - 0.1
            : gy + (entity.position.y > 0 && entity.category === 'npc' ? entity.position.y : 0);

    ref.baseY = targetY;
    ref.group.position.set(entity.position.x, targetY, entity.position.z);
    ref.group.rotation.y = entity.rotationY || 0;
    ref.group.scale.setScalar(entity.scale || 1);
    ref.group.visible = !entity.collected && !entity.defeated;

    if (ref.animParts.hinge) {
      if (entity.kind === 'chest') {
        ref.animParts.hinge.rotation.x = entity.opened ? -1.65 : 0;
        if (ref.animParts.crystal) ref.animParts.crystal.visible = !entity.opened;
      } else if (entity.kind === 'door') {
        ref.animParts.hinge.rotation.y = entity.opened ? -Math.PI * 0.52 : 0;
      }
    }
    if (ref.animParts.coreGlow && entity.kind === 'switch') {
      const m = ref.animParts.coreGlow.material as THREE.MeshStandardMaterial;
      m.color.set(entity.activated ? '#46e3b7' : '#d69e42');
      m.emissive.set(entity.activated ? '#2cd6a5' : '#b8771a');
      m.emissiveIntensity = entity.activated ? 2.0 : 0.8;
    }
    if (this.selectionBox && this.selectedEntityId === entity.id) {
      this.selectionBox.update();
    }
  }

  public removeEntityMesh(entityId: string) {
    const ref = this.entityRefs.get(entityId);
    if (!ref) return;
    this.entityGroup.remove(ref.group);
    this.disposeObject(ref.group);
    this.entityRefs.delete(entityId);
    if (this.selectedEntityId === entityId) {
      this.setSelectedEntity(null);
    }
  }

  private addEntityMesh(entity: WorldEntity) {
    const ref = buildEntityModel(entity, this.textures, this.blueprint.style);
    const gy = getTerrainHeight(entity.position.x, entity.position.z, this.blueprint.terrain);
    const baseY =
      entity.kind === 'dragon'
        ? Math.max(gy + 8, entity.position.y || 12)
        : entity.kind === 'boat'
          ? Math.max(this.blueprint.terrain.waterLevel + 0.08, gy)
          : entity.kind === 'bridge'
            ? this.blueprint.terrain.waterLevel - 0.1
            : gy;
    ref.baseY = baseY;
    ref.baseX = entity.position.x;
    ref.baseZ = entity.position.z;
    ref.group.position.set(entity.position.x, baseY, entity.position.z);
    ref.group.visible = !entity.collected && !entity.defeated;
    this.entityGroup.add(ref.group);
    this.entityRefs.set(entity.id, ref);
  }

  public rebuildWorld(blueprint: WorldBlueprint, resetSpawn = false) {
    this.blueprint = structuredClone(blueprint);
    this.clearGroup(this.worldGroup);
    this.clearGroup(this.foliageGroup);
    this.clearGroup(this.entityGroup);
    this.entityRefs.clear();

    this.buildTerrainMesh();
    this.buildRoads();
    this.buildWaterPlane();
    this.buildFoliageInstances();
    this.rebuildWeather();

    blueprint.entities.forEach((e) => this.addEntityMesh(e));

    if (resetSpawn) {
      const sy = getTerrainHeight(blueprint.spawn.x, blueprint.spawn.z, blueprint.terrain);
      this.playerState.position = {
        x: blueprint.spawn.x,
        y: Math.max(sy + 0.6, blueprint.spawn.y),
        z: blueprint.spawn.z,
      };
    }

    this.avatar.group.visible =
      this.mode !== 'preview' &&
      !(this.mode === 'play' && this.playerState.cameraMode === 'first') &&
      !this.playerState.activeVehicleId;

    this.applyAtmosphere();
    if (this.selectedEntityId) {
      this.setSelectedEntity(this.selectedEntityId);
    }
  }

  private buildTerrainMesh() {
    const t = this.blueprint.terrain;
    const totalSize = t.size * 1.35; // Extend beyond playable zone into horizon fog
    const segs = this.graphics.quality === 'high' ? 112 : this.graphics.quality === 'medium' ? 84 : 60;
    const geo = new THREE.PlaneGeometry(totalSize, totalSize, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    _colorA.set(t.grassColor);
    _colorB.set(t.rockColor);
    _colorC.set(t.sandColor);
    const snowCol = new THREE.Color(t.snowColor);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z, t);
      pos.setY(i, y);

      const slope = getTerrainSlope(x, z, t);
      if (y < t.waterLevel + 1.35) {
        tmpCol.copy(_colorC);
      } else if (y > t.maxHeight * 0.72) {
        const st = Math.min(1, (y - t.maxHeight * 0.72) / (t.maxHeight * 0.25));
        tmpCol.copy(_colorB).lerp(snowCol, st);
      } else if (slope > 0.42) {
        tmpCol.copy(_colorA).lerp(_colorB, Math.min(1, (slope - 0.42) * 2.2));
      } else {
        tmpCol.copy(_colorA);
        // Subtle organic variation
        const v = (Math.sin(x * 0.14) * Math.cos(z * 0.14)) * 0.06;
        tmpCol.offsetHSL(0, 0, v);
      }

      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: this.blueprint.style === 'cartoon' ? 0.88 : 0.92,
      metalness: 0.04,
      flatShading: this.blueprint.style === 'low-poly' || this.blueprint.style === 'pixel-3d',
    });

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.receiveShadow = true;
    this.worldGroup.add(this.terrainMesh);
  }

  private buildRoads() {
    const t = this.blueprint.terrain;
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.textures.roadMap,
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.blueprint.roads.forEach((road) => {
      const steps = 14;
      for (let i = 0; i < steps; i++) {
        const a = i / steps;
        const b = (i + 1) / steps;
        const x1 = road.from.x + (road.to.x - road.from.x) * a;
        const z1 = road.from.z + (road.to.z - road.from.z) * a;
        const x2 = road.from.x + (road.to.x - road.from.x) * b;
        const z2 = road.from.z + (road.to.z - road.from.z) * b;
        const mx = (x1 + x2) * 0.5;
        const mz = (z1 + z2) * 0.5;
        const my = getTerrainHeight(mx, mz, t);
        if (my < t.waterLevel + 0.3) continue; // Bridge handles river span
        const len = Math.hypot(x2 - x1, z2 - z1) + 0.4;
        const angle = Math.atan2(x2 - x1, z2 - z1);
        const seg = new THREE.Mesh(new THREE.BoxGeometry(road.width, 0.14, len), roadMat);
        seg.position.set(mx, my + 0.04, mz);
        seg.rotation.y = angle;
        seg.receiveShadow = true;
        this.worldGroup.add(seg);
      }
    });
  }

  private buildWaterPlane() {
    const t = this.blueprint.terrain;
    const waterGeo = new THREE.PlaneGeometry(t.size * 3.8, t.size * 3.8, 36, 36);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: t.waterColor,
      roughness: 0.14,
      metalness: 0.18,
      transparent: true,
      opacity: 0.82,
      clearcoat: 0.8,
      clearcoatRoughness: 0.12,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = t.waterLevel;
    this.waterMesh.receiveShadow = true;
    this.worldGroup.add(this.waterMesh);
  }

  private buildFoliageInstances() {
    const t = this.blueprint.terrain;
    const rng = getSeededRandom(t.seed + 77);
    const vegScale = this.graphics.vegetationScale;
    const maxTrees = Math.floor(t.treeDensity * 210 * vegScale);
    const maxRocks = Math.floor(t.rockDensity * 95 * vegScale);
    const half = t.size * 0.46;

    const validSpot = (x: number, z: number, minPad: number): number | null => {
      const y = getTerrainHeight(x, z, t);
      if (y < t.waterLevel + 1.0 || y > t.maxHeight * 0.72) return null;
      if (getTerrainSlope(x, z, t) > 0.55) return null;
      if (t.hasRiver && Math.abs(z - getRiverCenterZ(x, t)) < 7.5) return null;
      if (Math.hypot(x - this.blueprint.spawn.x, z - this.blueprint.spawn.z) < 10) return null;
      // Avoid center village plaza
      if (Math.hypot(x, z - 20) < 14) return null;
      for (const e of this.blueprint.entities) {
        if (Math.hypot(x - e.position.x, z - e.position.z) < (e.collisionRadius || 3) + minPad) {
          return null;
        }
      }
      return y;
    };

    // Instanced composite pine trees (trunk + lower canopy + upper canopy)
    const treePositions: { x: number; y: number; z: number; s: number; rot: number; tint: number }[] = [];
    for (let i = 0; i < maxTrees * 3 && treePositions.length < maxTrees; i++) {
      const x = (rng() - 0.5) * half * 2;
      const z = (rng() - 0.5) * half * 2;
      const y = validSpot(x, z, 2.2);
      if (y !== null) {
        treePositions.push({
          x,
          y,
          z,
          s: 0.75 + rng() * 0.7,
          rot: rng() * Math.PI * 2,
          tint: (rng() - 0.5) * 0.14,
        });
      }
    }

    if (treePositions.length > 0) {
      const flat = this.blueprint.style === 'low-poly' || this.blueprint.style === 'pixel-3d';
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 2.6, 6);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.92, flatShading: flat });
      const leafColor =
        t.primaryBiome === 'desert' || t.primaryBiome === 'wasteland'
          ? '#6f7341'
          : t.primaryBiome === 'tundra' || t.primaryBiome === 'alpine'
            ? '#33594d'
            : t.primaryBiome === 'cyber'
              ? '#244859'
              : '#2f6134';
      const foliageGeo1 = new THREE.ConeGeometry(2.15, 3.6, 7);
      const foliageGeo2 = new THREE.ConeGeometry(1.55, 3.1, 7);
      const foliageMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.85,
        flatShading: flat,
      });

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
      const cones1 = new THREE.InstancedMesh(foliageGeo1, foliageMat, treePositions.length);
      const cones2 = new THREE.InstancedMesh(foliageGeo2, foliageMat, treePositions.length);
      trunks.castShadow = !this.isSoftwareGl;
      cones1.castShadow = !this.isSoftwareGl;
      cones1.receiveShadow = true;

      const baseLeaf = new THREE.Color(leafColor);
      treePositions.forEach((p, idx) => {
        _dummy.position.set(p.x, p.y + 1.15 * p.s, p.z);
        _dummy.rotation.set(0, p.rot, 0);
        _dummy.scale.setScalar(p.s);
        _dummy.updateMatrix();
        trunks.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(p.x, p.y + 3.4 * p.s, p.z);
        _dummy.updateMatrix();
        cones1.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(p.x, p.y + 5.2 * p.s, p.z);
        _dummy.updateMatrix();
        cones2.setMatrixAt(idx, _dummy.matrix);

        _colorA.copy(baseLeaf).offsetHSL(p.tint * 0.25, p.tint * 0.3, p.tint * 0.5);
        cones1.setColorAt(idx, _colorA);
        _colorB.copy(_colorA).offsetHSL(0, 0, 0.06);
        cones2.setColorAt(idx, _colorB);
      });

      trunks.computeBoundingSphere();
      cones1.computeBoundingSphere();
      cones2.computeBoundingSphere();
      this.foliageGroup.add(trunks, cones1, cones2);
    }

    // Instanced boulders
    const rockPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }[] = [];
    for (let i = 0; i < maxRocks * 3 && rockPositions.length < maxRocks; i++) {
      const x = (rng() - 0.5) * half * 2;
      const z = (rng() - 0.5) * half * 2;
      const y = validSpot(x, z, 1.4);
      if (y !== null) {
        rockPositions.push({
          x,
          y,
          z,
          sx: 0.7 + rng() * 1.4,
          sy: 0.5 + rng() * 0.9,
          sz: 0.7 + rng() * 1.3,
          rot: rng() * Math.PI * 2,
        });
      }
    }

    if (rockPositions.length > 0) {
      const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
      const rockMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.92,
        metalness: 0.05,
        flatShading: true,
      });
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
      rocks.castShadow = !this.isSoftwareGl;
      rocks.receiveShadow = true;
      const baseRock = new THREE.Color(t.rockColor);

      rockPositions.forEach((p, idx) => {
        _dummy.position.set(p.x, p.y + p.sy * 0.25, p.z);
        _dummy.rotation.set(p.rot * 0.3, p.rot, 0);
        _dummy.scale.set(p.sx, p.sy, p.sz);
        _dummy.updateMatrix();
        rocks.setMatrixAt(idx, _dummy.matrix);
        _colorA.copy(baseRock).offsetHSL(0, 0, (rng() - 0.5) * 0.14);
        rocks.setColorAt(idx, _colorA);
      });
      rocks.computeBoundingSphere();
      this.foliageGroup.add(rocks);
    }
  }

  private rebuildWeather() {
    if (this.weatherPoints) {
      this.scene.remove(this.weatherPoints);
      this.weatherPoints.geometry.dispose();
      (this.weatherPoints.material as THREE.Material).dispose();
      this.weatherPoints = null;
    }

    const w = this.blueprint.lighting.weather;
    if (w === 'clear' || w === 'fog') return;

    const count = w === 'storm' ? 950 : w === 'rain' ? 750 : 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 140;
      positions[i * 3 + 1] = Math.random() * 48;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: w === 'embers' ? '#ff9d42' : w === 'snow' ? '#e8f1ff' : '#a8c6de',
      size: w === 'snow' ? 0.36 : w === 'embers' ? 0.32 : 0.24,
      transparent: true,
      opacity: w === 'embers' ? 0.85 : 0.62,
    });
    this.weatherPoints = new THREE.Points(geo, mat);
    this.scene.add(this.weatherPoints);
  }

  private applyAtmosphere() {
    const l = this.blueprint.lighting;
    const hour = ((l.timeOfDay % 24) + 24) % 24;
    const sunAngle = ((hour - 6) / 12) * Math.PI; // 0 sunrise, PI/2 noon, PI sunset
    const sinA = Math.sin(sunAngle);
    const cosA = Math.cos(sunAngle);
    const daylight = THREE.MathUtils.clamp((sinA + 0.18) / 0.85, 0, 1);

    this.sunOrb.position.set(cosA * 180, sinA * 165, -90);
    this.moonOrb.position.set(-cosA * 180, -sinA * 165, 90);
    this.sunOrb.visible = sinA > -0.15;
    this.moonOrb.visible = sinA < 0.25;

    this.sunLight.position.set(
      this.playerState.position.x + cosA * 75,
      Math.max(14, sinA * 85),
      this.playerState.position.z - 42
    );
    this.sunLight.target.position.set(this.playerState.position.x, 0, this.playerState.position.z);

    // Sky & fog color blend
    const nightSky = new THREE.Color('#0b1324');
    const duskSky = new THREE.Color('#cc7e54');
    const daySky =
      l.weather === 'rain' || l.weather === 'storm'
        ? new THREE.Color('#4d5f70')
        : l.weather === 'fog'
          ? new THREE.Color('#7a8791')
          : new THREE.Color('#80a8cc');

    const duskFactor = Math.max(0, 1 - Math.abs(sinA) * 3.2) * (this.blueprint.style === 'cyberpunk' ? 0.2 : 0.75);
    _colorA.copy(nightSky).lerp(daySky, daylight).lerp(duskSky, duskFactor);
    if (this.blueprint.style === 'cyberpunk') {
      _colorA.lerp(new THREE.Color('#0d1626'), 0.6);
    }

    this.scene.background = _colorA.clone();
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(_colorA);
    fog.density =
      l.weather === 'fog'
        ? Math.max(l.fogDensity, 0.011)
        : l.weather === 'storm'
          ? Math.max(l.fogDensity, 0.0085)
          : l.fogDensity;

    const sunColor = daylight > 0.35 ? '#fff0d4' : '#f29f6d';
    this.sunLight.color.set(sunColor);
    this.sunLight.intensity = THREE.MathUtils.lerp(0.28, l.sunIntensity, daylight);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.32, 0.88, daylight);
    this.hemiLight.color.set(daylight > 0.25 ? l.ambientTint : '#2f456e');
    this.rimLight.intensity = THREE.MathUtils.lerp(0.35, 0.5, daylight);

    (this.starPoints.material as THREE.PointsMaterial).opacity = THREE.MathUtils.clamp(
      (0.45 - daylight) * 2.2,
      0,
      0.95
    );
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onContextMenu = (e: MouseEvent) => e.preventDefault();

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    const code = e.code;
    this.keys.add(code);

    if (this.mode === 'play') {
      if (code === 'Space') {
        e.preventDefault();
        this.triggerJump();
      } else if (code === 'KeyE') {
        this.triggerInteract();
      } else if (code === 'KeyF') {
        this.toggleFlashlight();
      } else if (code === 'KeyJ') {
        this.triggerAttack();
      } else if (code === 'Escape') {
        this.callbacks.onPausedToggle?.();
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent) => {
    soundEngine.unlock();
    this.camDragging = true;
    this.dragButton = e.button;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };

    if (this.mode === 'play' && e.button === 0 && !this.paused && !this.playerState.activeVehicleId) {
      // Short click will attack on pointerUp if not dragged
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.camDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    const sens = 0.005 * (this.graphics.mouseSensitivity || 1);
    const inv = this.graphics.invertY ? -1 : 1;

    if (this.mode === 'play') {
      this.yaw -= dx * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * sens * inv, -0.35, 1.05);
    } else if (this.mode === 'editor') {
      if (this.dragButton === 2 || e.shiftKey) {
        // Pan editor target
        const right = _vecA.set(Math.cos(this.editorYaw), 0, -Math.sin(this.editorYaw));
        const forward = _vecB.set(Math.sin(this.editorYaw), 0, Math.cos(this.editorYaw));
        this.editorTarget.addScaledVector(right, -dx * 0.09);
        this.editorTarget.addScaledVector(forward, -dy * 0.09);
      } else {
        this.editorYaw -= dx * sens * 1.1;
        this.editorPitch = THREE.MathUtils.clamp(this.editorPitch + dy * sens * 1.1, 0.14, 1.38);
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.camDragging) return;
    this.camDragging = false;
    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);

    if (moved < 6) {
      if (this.mode === 'editor' && e.button === 0) {
        this.handleEditorClick(e);
      } else if (this.mode === 'play' && e.button === 0 && !this.paused && e.target === this.renderer.domElement) {
        this.triggerAttack();
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.mode === 'editor') {
      e.preventDefault();
      this.editorDist = THREE.MathUtils.clamp(this.editorDist + e.deltaY * 0.05, 16, 170);
    }
  };

  private handleEditorClick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_vecA.set(ndcX, ndcY, 0) as unknown as THREE.Vector2, this.camera);

    if (this.editorTool === 'place' && this.terrainMesh) {
      const hits = this.raycaster.intersectObject(this.terrainMesh);
      if (hits.length > 0) {
        const pt = hits[0].point;
        this.callbacks.onPlaceAt?.({ x: Number(pt.x.toFixed(1)), y: 0, z: Number(pt.z.toFixed(1)) });
      }
      return;
    }

    if ((this.editorTool === 'raise' || this.editorTool === 'lower') && this.terrainMesh) {
      const hits = this.raycaster.intersectObject(this.terrainMesh);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const ix = Math.round(pt.x / 8);
        const iz = Math.round(pt.z / 8);
        this.callbacks.onTerrainSculpt?.(ix, iz, this.editorTool === 'raise' ? 2.4 : -2.4);
      }
      return;
    }

    // Select entity
    const hits = this.raycaster.intersectObjects(this.entityGroup.children, true);
    if (hits.length > 0) {
      let obj: THREE.Object3D | null = hits[0].object;
      while (obj && !obj.userData?.entityId) {
        obj = obj.parent;
      }
      const id = obj?.userData?.entityId ?? null;
      this.setSelectedEntity(id);
      this.callbacks.onSelectEntity?.(id);
    } else {
      this.setSelectedEntity(null);
      this.callbacks.onSelectEntity?.(null);
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private tick = () => {
    if (this.disposed) return;
    const rawDelta = this.clock.getDelta();
    const dt = Math.min(rawDelta, 0.05);
    this.elapsed += dt;

    this.fpsFrames++;
    this.fpsAccum += rawDelta;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    if (!this.paused) {
      if (this.blueprint.lighting.autoCycle && this.mode === 'play') {
        this.blueprint.lighting.timeOfDay =
          (this.blueprint.lighting.timeOfDay + (dt * this.blueprint.lighting.cycleSpeed) / 60) % 24;
      }
      this.applyAtmosphere();
      this.updateWaterAndWeather(dt);
      this.updateEntities(dt);
      if (this.mode === 'play') {
        this.updatePlayer(dt);
      }
      this.updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);

    this.hudTimer += dt;
    if (this.mode === 'play' && this.hudTimer >= 0.12) {
      this.hudTimer = 0;
      const gy = getTerrainHeight(
        this.playerState.position.x,
        this.playerState.position.z,
        this.blueprint.terrain
      );
      this.callbacks.onPlayerHudUpdate?.({
        health: Math.round(this.playerState.health),
        maxHealth: this.playerState.maxHealth,
        stamina: Math.round(this.playerState.stamina),
        maxStamina: this.playerState.maxStamina,
        position: { ...this.playerState.position },
        fps: this.currentFps,
        timeOfDay: this.blueprint.lighting.timeOfDay,
        activeVehicle: this.playerState.activeVehicleId,
        inWater: gy < this.blueprint.terrain.waterLevel - 0.1,
      });
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateWaterAndWeather(dt: number) {
    if (this.waterMesh) {
      this.waterMesh.position.y =
        this.blueprint.terrain.waterLevel + Math.sin(this.elapsed * 1.1) * 0.12;
    }
    if (this.weatherPoints) {
      const w = this.blueprint.lighting.weather;
      const pos = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
      const fall = w === 'snow' ? 4.5 : w === 'embers' ? -3.2 : 24;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - fall * dt;
        if (y < 0) y = 46;
        if (y > 48) y = 2;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
      this.weatherPoints.position.x = this.playerState.position.x;
      this.weatherPoints.position.z = this.playerState.position.z;
    }
  }

  private updateEntities(dt: number) {
    const px = this.playerState.position.x;
    const pz = this.playerState.position.z;
    let closest: WorldEntity | null = null;
    let closestDist = 5.4;

    for (const ref of this.entityRefs.values()) {
      const e = ref.entity;
      if (e.collected || e.defeated) continue;
      const ap = ref.animParts;

      // Ambient animations
      if (ap.blades) ap.blades.rotation.z -= dt * 0.9;
      if (ap.ringA) ap.ringA.rotation.z += dt * 1.3;
      if (ap.ringB) ap.ringB.rotation.z -= dt * 1.9;
      if (ap.crystal) {
        ap.crystal.rotation.y += dt * 1.5;
        ap.crystal.position.y = (e.kind === 'quest_giver' ? 2.75 : e.kind === 'save_beacon' ? 3.15 : e.kind === 'ruins' ? 3.2 : e.kind === 'chest' ? 0.78 : 1.18) + Math.sin(this.elapsed * 2.4 + ref.patrolAngle) * 0.14;
      }
      if (ap.flame) {
        const s = 0.88 + Math.sin(this.elapsed * 14 + ref.patrolAngle) * 0.15;
        ap.flame.scale.set(1, s, 1);
      }

      // NPC / Enemy / Dragon AI
      if (e.category === 'npc' && this.mode === 'play') {
        const distToPlayer = Math.hypot(ref.group.position.x - px, ref.group.position.z - pz);

        if (e.kind === 'dragon') {
          ref.patrolAngle += dt * 0.55;
          const r = e.patrolRadius || 16;
          const tx = ref.baseX + Math.cos(ref.patrolAngle) * r;
          const tz = ref.baseZ + Math.sin(ref.patrolAngle) * r;
          const ty = ref.baseY + Math.sin(this.elapsed * 1.4) * 2.4;
          const dx = tx - ref.group.position.x;
          const dz = tz - ref.group.position.z;
          ref.group.position.set(tx, ty, tz);
          ref.group.rotation.y = Math.atan2(dx, dz);
          if (ap.wings) {
            const flap = Math.sin(this.elapsed * 5.2) * 0.48;
            ap.wings[0].rotation.z = flap;
            ap.wings[1].rotation.z = -flap;
          }
          if (ap.tail) ap.tail.rotation.y = Math.sin(this.elapsed * 3.1) * 0.25;
        } else if (e.hostile) {
          if (distToPlayer < 18 && distToPlayer > 2.2) {
            // Chase player smoothly
            const dirX = (px - ref.group.position.x) / distToPlayer;
            const dirZ = (pz - ref.group.position.z) / distToPlayer;
            const speed = e.kind === 'golem' ? 2.8 : 4.2;
            const nx = ref.group.position.x + dirX * speed * dt;
            const nz = ref.group.position.z + dirZ * speed * dt;
            ref.group.position.set(nx, getTerrainHeight(nx, nz, this.blueprint.terrain), nz);
            ref.group.rotation.y = Math.atan2(dirX, dirZ);
            if (ap.leftLeg && ap.rightLeg) {
              const swing = Math.sin(this.elapsed * 8) * 0.55;
              ap.leftLeg.rotation.x = swing;
              ap.rightLeg.rotation.x = -swing;
            }
          } else if (distToPlayer <= 2.5 && this.blueprint.gameplay.combatEnabled) {
            const cd = (this.enemyCooldowns.get(e.id) || 0) - dt;
            if (cd <= 0) {
              this.enemyCooldowns.set(e.id, 1.35);
              if (this.blueprint.gameplay.healthEnabled) {
                const dmg = e.damage || 10;
                this.playerState.health = Math.max(0, this.playerState.health - dmg);
                this.callbacks.onPlayerDamaged?.(dmg, this.playerState.health);
              }
            } else {
              this.enemyCooldowns.set(e.id, cd);
            }
          }
        } else if (e.patrolRadius && e.patrolRadius > 1) {
          ref.patrolAngle += dt * 0.28;
          const pr = e.patrolRadius * 0.45;
          const tx = ref.baseX + Math.cos(ref.patrolAngle) * pr;
          const tz = ref.baseZ + Math.sin(ref.patrolAngle) * pr;
          ref.group.rotation.y = Math.atan2(tx - ref.group.position.x, tz - ref.group.position.z);
          ref.group.position.set(tx, getTerrainHeight(tx, tz, this.blueprint.terrain), tz);
          if (ap.leftLeg && ap.rightLeg) {
            const sw = Math.sin(this.elapsed * 4.5 + ref.patrolAngle) * 0.28;
            ap.leftLeg.rotation.x = sw;
            ap.rightLeg.rotation.x = -sw;
          }
        }

        // Keep HP bar facing camera
        if (ref.hpBar && e.maxHealth) {
          const pct = Math.max(0.01, (e.health ?? e.maxHealth) / e.maxHealth);
          ref.hpBar.scale.x = pct;
          ref.hpBar.lookAt(this.camera.position);
        }
      }

      // Check interactable proximity
      if (this.mode === 'play' && !this.playerState.activeVehicleId && e.interactable && !e.hostile) {
        const d = Math.hypot(ref.group.position.x - px, ref.group.position.z - pz);
        const reach = e.category === 'vehicle' ? 5.8 : e.kind === 'door' ? 5.0 : 4.2;
        if (d < reach && d < closestDist) {
          closestDist = d;
          closest = e;
        }
      }
    }

    if (closest?.id !== this.nearestInteractable?.id) {
      this.nearestInteractable = closest;
      if (closest) {
        const verb =
          closest.category === 'npc'
            ? `Talk to ${closest.name}`
            : closest.category === 'vehicle'
              ? `Board ${closest.name}`
              : closest.kind === 'chest'
                ? closest.opened
                  ? `${closest.name} (Empty)`
                  : `Open ${closest.name}`
                : closest.kind === 'door'
                  ? closest.opened
                    ? `Close ${closest.name}`
                    : `Open ${closest.name}`
                  : closest.kind === 'crystal'
                    ? `Collect ${closest.name}`
                    : closest.kind === 'campfire'
                      ? 'Rest at Campfire'
                      : closest.kind === 'save_beacon'
                        ? 'Save Progress'
                        : closest.kind === 'switch'
                          ? closest.activated
                            ? 'Switch Activated'
                            : `Activate ${closest.name}`
                          : closest.kind === 'portal'
                            ? `Enter ${closest.name}`
                            : `Read ${closest.name}`;
        this.callbacks.onInteractPrompt?.(closest, verb);
      } else {
        this.callbacks.onInteractPrompt?.(null, '');
      }
    }
  }

  private updatePlayer(dt: number) {
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.attackTimer > 0) this.attackTimer -= dt;

    // Input axes
    let ix = this.mobileInput.moveX;
    let iz = this.mobileInput.moveZ;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

    const moving = Math.hypot(ix, iz) > 0.08;
    const t = this.blueprint.terrain;
    const bound = t.size * 0.48;

    // Vehicle driving mode
    if (this.playerState.activeVehicleId) {
      const ref = this.entityRefs.get(this.playerState.activeVehicleId);
      if (!ref) {
        this.playerState.activeVehicleId = null;
        return;
      }
      const v = ref.entity;
      const maxSpeed = v.maxSpeed || 24;
      const turnRate = v.turnRate || 2.1;

      if (iz > 0.1) this.vehicleSpeed = THREE.MathUtils.damp(this.vehicleSpeed, maxSpeed, 2.2, dt);
      else if (iz < -0.1) this.vehicleSpeed = THREE.MathUtils.damp(this.vehicleSpeed, -maxSpeed * 0.45, 3, dt);
      else this.vehicleSpeed = THREE.MathUtils.damp(this.vehicleSpeed, 0, 2.4, dt);

      if (Math.abs(this.vehicleSpeed) > 0.4) {
        const steerSign = this.vehicleSpeed >= 0 ? 1 : -1;
        ref.group.rotation.y -= ix * turnRate * dt * steerSign;
      }
      const nx = THREE.MathUtils.clamp(
        ref.group.position.x + Math.sin(ref.group.rotation.y) * this.vehicleSpeed * dt,
        -bound,
        bound
      );
      const nz = THREE.MathUtils.clamp(
        ref.group.position.z + Math.cos(ref.group.rotation.y) * this.vehicleSpeed * dt,
        -bound,
        bound
      );
      const gy = getTerrainHeight(nx, nz, t);
      const ny =
        v.kind === 'boat'
          ? Math.max(t.waterLevel + 0.08, gy)
          : v.kind === 'aircraft' || v.kind === 'spaceship'
            ? gy + 4.5 + Math.sin(this.elapsed * 2) * 0.4
            : Math.max(t.waterLevel + 0.2, gy);

      ref.group.position.set(nx, ny, nz);
      v.position = { x: nx, y: ny, z: nz };
      v.rotationY = ref.group.rotation.y;
      if (ref.animParts.wheels) {
        ref.animParts.wheels.forEach((wh) => (wh.rotation.x += this.vehicleSpeed * dt * 1.4));
      }
      this.playerState.position = { x: nx, y: ny + 1.2, z: nz };
      this.yaw = ref.group.rotation.y + Math.PI;
      return;
    }

    // Standard character movement
    const wantSprint =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.mobileInput.sprinting) &&
      moving &&
      (!this.blueprint.gameplay.staminaEnabled || this.playerState.stamina > 4);

    if (wantSprint && this.blueprint.gameplay.staminaEnabled) {
      this.playerState.stamina = Math.max(0, this.playerState.stamina - 22 * dt);
    } else if (this.blueprint.gameplay.staminaEnabled) {
      this.playerState.stamina = Math.min(this.playerState.maxStamina, this.playerState.stamina + 16 * dt);
    }

    const speed =
      this.blueprint.gameplay.moveSpeed *
      (wantSprint ? this.blueprint.gameplay.sprintMultiplier : 1);

    let nx = this.playerState.position.x;
    let nz = this.playerState.position.z;

    if (moving) {
      const len = Math.hypot(ix, iz);
      const mx = ix / len;
      const mz = iz / len;
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      const moveX = (-sinY * mz + cosY * mx) * speed * dt;
      const moveZ = (-cosY * mz - sinY * mx) * speed * dt;
      nx = THREE.MathUtils.clamp(nx + moveX, -bound, bound);
      nz = THREE.MathUtils.clamp(nz + moveZ, -bound, bound);

      const targetRot = Math.atan2(moveX, moveZ);
      let diff = targetRot - this.playerState.rotationY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerState.rotationY += diff * Math.min(1, dt * 12);

      this.walkPhase += dt * (wantSprint ? 13 : 8.5);
      this.footstepTimer -= dt;
      if (this.grounded && this.footstepTimer <= 0) {
        this.footstepTimer = wantSprint ? 0.28 : 0.42;
        soundEngine.playFootstep(wantSprint);
      }
    } else {
      this.walkPhase = THREE.MathUtils.damp(this.walkPhase, 0, 5, dt);
    }

    // Simple solid-cylinder collision push-out
    this.entityRefs.forEach((ref) => {
      const e = ref.entity;
      if (e.collected || e.defeated || e.collisionRadius <= 0 || e.kind === 'dragon') return;
      if (e.kind === 'door' && e.opened) return;
      if (e.kind === 'bridge') return;
      const minD = e.collisionRadius + 0.65;
      const dx = nx - ref.group.position.x;
      const dz = nz - ref.group.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < minD) {
        const push = minD - d;
        nx += (dx / d) * push;
        nz += (dz / d) * push;
      }
    });

    // Gravity & ground detection (support bridge deck height too)
    let groundY = getTerrainHeight(nx, nz, t);
    // Bridge deck walkability check
    this.entityRefs.forEach((ref) => {
      if (ref.entity.kind === 'bridge') {
        const bx = nx - ref.group.position.x;
        const bz = nz - ref.group.position.z;
        const cos = Math.cos(-ref.group.rotation.y);
        const sin = Math.sin(-ref.group.rotation.y);
        const lx = bx * cos - bz * sin;
        const lz = bx * sin + bz * cos;
        if (Math.abs(lx) < 2.6 && Math.abs(lz) < 9.8) {
          groundY = Math.max(groundY, t.waterLevel + 2.75);
        }
      }
    });

    const minFloor = Math.max(groundY, t.waterLevel - 0.65);
    this.velY -= this.blueprint.gameplay.gravity * dt;
    let ny = this.playerState.position.y + this.velY * dt;

    if (ny <= minFloor) {
      if (!this.grounded && this.velY < -6) {
        soundEngine.playLand();
      }
      ny = minFloor;
      this.velY = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    this.playerState.position = { x: nx, y: ny, z: nz };

    // Avatar transform & procedural limb animation
    this.avatar.group.position.set(nx, ny, nz);
    this.avatar.group.rotation.y = this.playerState.rotationY;

    const swing = moving ? Math.sin(this.walkPhase) * (wantSprint ? 0.72 : 0.48) : 0;
    this.avatar.leftLeg.rotation.x = swing;
    this.avatar.rightLeg.rotation.x = -swing;
    this.avatar.leftArm.rotation.x = -swing * 0.8;
    if (this.attackTimer > 0) {
      this.avatar.rightArm.rotation.x = -1.6 + Math.sin(this.attackTimer * 22) * 0.9;
    } else {
      this.avatar.rightArm.rotation.x = swing * 0.65;
    }
    this.avatar.cape.rotation.x = 0.14 + (moving ? (wantSprint ? 0.55 : 0.32) : 0.08) + Math.sin(this.elapsed * 3) * 0.04;

    // Update flashlight beam
    if (this.playerState.flashlightOn) {
      this.flashLight.intensity = 18;
      this.flashLight.position.set(nx, ny + 1.8, nz);
      this.flashTarget.position.set(
        nx - Math.sin(this.yaw) * 12,
        ny + 1.2 - this.pitch * 8,
        nz - Math.cos(this.yaw) * 12
      );
    } else {
      this.flashLight.intensity = 0;
    }
  }

  private updateCamera(dt: number) {
    if (this.mode === 'preview') {
      const a = this.elapsed * 0.11;
      const r = 68;
      _vecA.set(Math.sin(a) * r, 34 + Math.sin(a * 0.7) * 5, Math.cos(a) * r);
      this.camera.position.lerp(_vecA, Math.min(1, dt * 3));
      this.camera.lookAt(0, 6, -10);
      return;
    }

    if (this.mode === 'editor') {
      const cx = this.editorTarget.x + Math.sin(this.editorYaw) * Math.cos(this.editorPitch) * this.editorDist;
      const cy = this.editorTarget.y + Math.sin(this.editorPitch) * this.editorDist;
      const cz = this.editorTarget.z + Math.cos(this.editorYaw) * Math.cos(this.editorPitch) * this.editorDist;
      const gy = getTerrainHeight(cx, cz, this.blueprint.terrain);
      _vecA.set(cx, Math.max(gy + 3, cy), cz);
      this.camera.position.lerp(_vecA, Math.min(1, dt * 8));
      this.camera.lookAt(this.editorTarget);
      return;
    }

    // Play mode
    const px = this.playerState.position.x;
    const py = this.playerState.position.y;
    const pz = this.playerState.position.z;

    if (this.playerState.cameraMode === 'first' && !this.playerState.activeVehicleId) {
      this.camera.position.set(px, py + 1.78, pz);
      _vecC.set(
        px - Math.sin(this.yaw) * Math.cos(this.pitch) * 10,
        py + 1.78 - Math.sin(this.pitch) * 10,
        pz - Math.cos(this.yaw) * Math.cos(this.pitch) * 10
      );
      this.camera.lookAt(_vecC);
    } else {
      const dist = this.playerState.activeVehicleId ? 11.5 : 8.6;
      const tx = px + Math.sin(this.yaw) * Math.cos(this.pitch) * dist;
      const tz = pz + Math.cos(this.yaw) * Math.cos(this.pitch) * dist;
      const groundAtCam = getTerrainHeight(tx, tz, this.blueprint.terrain);
      const ty = Math.max(groundAtCam + 1.6, py + 2.5 + Math.sin(this.pitch) * dist * 0.72);
      _vecA.set(tx, ty, tz);
      const lerpAlpha = 1 - Math.exp(-9 * dt);
      this.camera.position.lerp(_vecA, lerpAlpha);
      this.camera.lookAt(px, py + 1.65, pz);
    }
  }

  private clearGroup(group: THREE.Group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      this.disposeObject(child);
    }
  }

  private disposeObject(obj: THREE.Object3D) {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('webglcontextlost', this.onContextLost);

    this.clearGroup(this.worldGroup);
    this.clearGroup(this.foliageGroup);
    this.clearGroup(this.entityGroup);
    this.disposeObject(this.avatar.group);
    if (this.weatherPoints) {
      this.weatherPoints.geometry.dispose();
      (this.weatherPoints.material as THREE.Material).dispose();
    }
    this.starPoints.geometry.dispose();
    (this.starPoints.material as THREE.Material).dispose();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
