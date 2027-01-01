import * as THREE from 'three';
import { WorldEntity, WorldStyle } from '../types/world';
import { ProceduralTexturePack } from './textures';

export interface BuiltEntityRef {
  entity: WorldEntity;
  group: THREE.Group;
  animParts: {
    hinge?: THREE.Object3D;
    blades?: THREE.Object3D;
    ringA?: THREE.Object3D;
    ringB?: THREE.Object3D;
    flame?: THREE.Object3D;
    crystal?: THREE.Object3D;
    wings?: THREE.Object3D[];
    leftLeg?: THREE.Object3D;
    rightLeg?: THREE.Object3D;
    leftArm?: THREE.Object3D;
    rightArm?: THREE.Object3D;
    tail?: THREE.Object3D;
    coreGlow?: THREE.Mesh;
    wheels?: THREE.Object3D[];
    propeller?: THREE.Object3D;
  };
  baseY: number;
  baseX: number;
  baseZ: number;
  patrolAngle: number;
  hpBar?: THREE.Mesh;
}

function mat(
  color: string | number,
  roughness = 0.72,
  metalness = 0.08,
  opts: Partial<THREE.MeshStandardMaterialParameters> = {},
  style?: WorldStyle
): THREE.MeshStandardMaterial {
  const flatShading = style === 'low-poly' || style === 'pixel-3d';
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading,
    ...opts,
  });
}

function addShadowDisc(group: THREE.Group, radius: number, tex: THREE.CanvasTexture) {
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.2, radius * 2.2),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.04;
  group.add(disc);
}

function enableShadows(group: THREE.Group, cast = true, receive = true) {
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if ((mesh.material as THREE.MeshBasicMaterial)?.depthWrite !== false) {
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
      }
    }
  });
}

export function buildEntityModel(
  entity: WorldEntity,
  textures: ProceduralTexturePack,
  style: WorldStyle
): BuiltEntityRef {
  const group = new THREE.Group();
  group.userData = { entityId: entity.id };
  const animParts: BuiltEntityRef['animParts'] = {};

  switch (entity.category) {
    case 'structure':
      buildStructure(group, entity, textures, style, animParts);
      break;
    case 'interactive':
      buildInteractive(group, entity, textures, style, animParts);
      break;
    case 'npc':
      buildNpcOrCreature(group, entity, textures, style, animParts);
      break;
    case 'vehicle':
      buildVehicle(group, entity, textures, style, animParts);
      break;
  }

  let hpBar: THREE.Mesh | undefined;
  if (entity.category === 'npc' && entity.hostile && entity.maxHealth) {
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(entity.kind === 'dragon' ? 3.2 : 1.4, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x15151a, side: THREE.DoubleSide })
    );
    const barY = entity.kind === 'dragon' ? 4.4 : entity.kind === 'golem' ? 3.1 : 2.35;
    barBg.position.y = barY;
    group.add(barBg);

    hpBar = new THREE.Mesh(
      new THREE.PlaneGeometry(entity.kind === 'dragon' ? 3.1 : 1.32, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xe35446, side: THREE.DoubleSide })
    );
    hpBar.position.set(0, barY, 0.01);
    group.add(hpBar);
  }

  group.scale.setScalar(entity.scale || 1);
  group.rotation.y = entity.rotationY || 0;
  enableShadows(group, true, true);

  return {
    entity,
    group,
    animParts,
    baseY: entity.position.y,
    baseX: entity.position.x,
    baseZ: entity.position.z,
    patrolAngle: Math.random() * Math.PI * 2,
    hpBar,
  };
}

function buildStructure(
  group: THREE.Group,
  entity: WorldEntity,
  textures: ProceduralTexturePack,
  style: WorldStyle,
  animParts: BuiltEntityRef['animParts']
) {
  const stone = mat('#90949c', 0.85, 0.06, { map: textures.stoneMap }, style);
  const darkStone = mat('#525760', 0.88, 0.12, {}, style);
  const roof = mat(entity.color || '#7c372b', 0.72, 0.08, { map: textures.roofTileMap }, style);
  const wood = mat('#7b5536', 0.78, 0.05, { map: textures.woodMap }, style);
  const metal = mat('#8d99a6', 0.28, 0.86, {}, style);
  const glowAmber = mat('#f5be58', 0.35, 0.1, { emissive: '#e89830', emissiveIntensity: 1.5 }, style);

  if (entity.kind === 'castle') {
    // Foundation plinth
    const base = new THREE.Mesh(new THREE.BoxGeometry(16, 2.2, 16), darkStone);
    base.position.y = 1.1;
    group.add(base);

    // Central keep
    const keep = new THREE.Mesh(new THREE.BoxGeometry(8.5, 11, 8.5), stone);
    keep.position.set(0, 7.5, -1.2);
    group.add(keep);

    // Keep spire roof
    const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(6.4, 5.2, 4), roof);
    keepRoof.position.set(0, 15.6, -1.2);
    keepRoof.rotation.y = Math.PI / 4;
    group.add(keepRoof);

    // Curtain walls
    const wallGeo = new THREE.BoxGeometry(14, 5.2, 1.4);
    const backWall = new THREE.Mesh(wallGeo, stone);
    backWall.position.set(0, 4.6, -6.8);
    group.add(backWall);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.2, 14), stone);
    leftWall.position.set(-6.8, 4.6, 0);
    group.add(leftWall);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.2, 14), stone);
    rightWall.position.set(6.8, 4.6, 0);
    group.add(rightWall);

    // Gate archway wings
    const frontL = new THREE.Mesh(new THREE.BoxGeometry(4.6, 5.2, 1.5), stone);
    frontL.position.set(-4.6, 4.6, 6.8);
    group.add(frontL);
    const frontR = new THREE.Mesh(new THREE.BoxGeometry(4.6, 5.2, 1.5), stone);
    frontR.position.set(4.6, 4.6, 6.8);
    group.add(frontR);
    const archTop = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.8, 1.8), darkStone);
    archTop.position.set(0, 6.6, 6.8);
    group.add(archTop);

    // 4 Corner Towers + conical roofs + banners
    const corners = [
      [-6.9, -6.9],
      [6.9, -6.9],
      [-6.9, 6.9],
      [6.9, 6.9],
    ];
    corners.forEach(([cx, cz]) => {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.25, 10.5, 10), stone);
      tower.position.set(cx, 7.2, cz);
      group.add(tower);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.7, 3.8, 10), roof);
      cap.position.set(cx, 14.3, cz);
      group.add(cap);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6), metal);
      pole.position.set(cx, 17.0, cz);
      group.add(pole);

      const flag = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.7, 0.08),
        mat('#b83b32', 0.8, 0.05, {}, style)
      );
      flag.position.set(cx + 0.7, 17.6, cz);
      group.add(flag);
    });

    // Warm windows on central keep
    [[-2.2, 9.2], [2.2, 9.2], [0, 11.4]].forEach(([wx, wy]) => {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.2), glowAmber);
      win.position.set(wx, wy, 3.15);
      group.add(win);
    });
    return;
  }

  if (entity.kind === 'cottage') {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.6, 5.4), darkStone);
    plinth.position.y = 0.3;
    group.add(plinth);

    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(5.8, 3.2, 4.8),
      mat(entity.color || '#cfc5b3', 0.88, 0.02, {}, style)
    );
    walls.position.y = 2.2;
    group.add(walls);

    // Timber corner posts
    [[-2.9, -2.4], [2.9, -2.4], [-2.9, 2.4], [2.9, 2.4]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.4, 0.32), wood);
      post.position.set(px, 2.2, pz);
      group.add(post);
    });

    const roofMesh = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.8, 4), roof);
    roofMesh.position.y = 5.2;
    roofMesh.rotation.y = Math.PI / 4;
    group.add(roofMesh);

    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.4, 0.85), stone);
    chimney.position.set(1.8, 5.1, -1.0);
    group.add(chimney);

    const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.2), wood);
    door.position.set(0, 1.5, 2.45);
    group.add(door);

    [[-1.6, 2.2], [1.6, 2.2]].forEach(([wx, wy]) => {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.16), glowAmber);
      w.position.set(wx, wy, 2.45);
      group.add(w);
    });
    return;
  }

  if (entity.kind === 'windmill') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.8, 9.5, 8), stone);
    body.position.y = 4.75;
    group.add(body);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.2, 8), roof);
    cap.position.y = 10.6;
    group.add(cap);

    const blades = new THREE.Group();
    blades.position.set(0, 8.2, 2.05);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 10), metal);
    hub.rotation.x = Math.PI / 2;
    blades.add(hub);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.8, 0.15), wood);
      spar.position.y = 2.4;
      arm.add(spar);
      const sail = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 3.6, 0.06),
        mat('#dfd5bf', 0.9, 0.0, {}, style)
      );
      sail.position.set(0.45, 2.6, 0.08);
      arm.add(sail);
      blades.add(arm);
    }
    group.add(blades);
    animParts.blades = blades;
    return;
  }

  if (entity.kind === 'watchtower' || entity.kind === 'tower') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.5, 9.8, 8), stone);
    base.position.y = 4.9;
    group.add(base);
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.3, 0.6, 8), wood);
    deck.position.y = 10.0;
    group.add(deck);
    [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 0.22), wood);
      post.position.set(px, 11.4, pz);
      group.add(post);
    });
    const topRoof = new THREE.Mesh(new THREE.ConeGeometry(3.0, 2.4, 8), roof);
    topRoof.position.y = 13.7;
    group.add(topRoof);
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.55), glowAmber);
    beacon.position.y = 11.2;
    group.add(beacon);
    return;
  }

  if (entity.kind === 'ruins' || entity.kind === 'temple') {
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.8, 1.1, 8), darkStone);
    dais.position.y = 0.55;
    group.add(dais);
    const altar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 1.5), stone);
    altar.position.y = 1.75;
    group.add(altar);
    const rune = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.5),
      mat('#52c7e0', 0.2, 0.4, { emissive: '#38b5d4', emissiveIntensity: 1.6 }, style)
    );
    rune.position.y = 3.2;
    group.add(rune);
    animParts.crystal = rune;

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const h = i % 2 === 0 ? 5.6 : 3.2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, h, 8), stone);
      col.position.set(Math.cos(a) * 4.8, 1.0 + h * 0.5, Math.sin(a) * 4.8);
      if (i === 1) col.rotation.z = 0.14;
      group.add(col);
      if (h > 4) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 1.3), darkStone);
        cap.position.set(Math.cos(a) * 4.8, 1.0 + h + 0.2, Math.sin(a) * 4.8);
        group.add(cap);
      }
    }
    return;
  }

  if (entity.kind === 'cave_entrance') {
    const rockMat = mat('#4f535a', 0.94, 0.04, {}, style);
    // Archway boulders
    const positions = [
      [-3.8, 2.2, 0, 2.4, 3.2, 2.8],
      [3.8, 2.2, 0, 2.4, 3.2, 2.8],
      [-2.8, 4.8, -0.4, 2.2, 2.2, 2.8],
      [2.8, 4.8, -0.4, 2.2, 2.2, 2.8],
      [0, 5.9, -0.6, 3.4, 1.9, 3.2],
      [0, 2.6, -2.5, 4.2, 3.4, 1.8],
    ];
    positions.forEach(([x, y, z, sx, sy, sz], i) => {
      const m = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.2, 0),
        i === 5 ? mat('#0c0f15', 1.0, 0.0) : rockMat
      );
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      group.add(m);
    });
    // Glowing mineral crystals flanking the cavern mouth
    const cMat = mat('#4de0c5', 0.18, 0.35, { emissive: '#22b39b', emissiveIntensity: 1.5 }, style);
    [[-2.1, 1.1, 1.6], [2.2, 1.0, 1.4], [-1.7, 3.4, 1.2]].forEach(([cx, cy, cz]) => {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), cMat);
      c.position.set(cx, cy, cz);
      c.scale.set(0.65, 1.7, 0.65);
      group.add(c);
    });
    return;
  }

  if (entity.kind === 'bridge') {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.55, 19), wood);
    deck.position.y = 2.6;
    group.add(deck);
    [-2.05, 2.05].forEach((side) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.1, 19), wood);
      rail.position.set(side, 3.35, 0);
      group.add(rail);
      for (let z = -8; z <= 8; z += 4) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.36, 4.2, 0.36), darkStone);
        post.position.set(side, 1.8, z);
        group.add(post);
      }
    });
    return;
  }

  if (entity.kind === 'market_stall') {
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.1, 1.5), wood);
    counter.position.y = 0.55;
    group.add(counter);
    [[-1.75, -0.6], [1.75, -0.6], [-1.75, 0.6], [1.75, 0.6]].forEach(([px, pz]) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.8, 0.16), wood);
      p.position.set(px, 1.4, pz);
      group.add(p);
    });
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.18, 2.2),
      mat(entity.color || '#c4513b', 0.85, 0.0, {}, style)
    );
    awning.position.set(0, 2.85, 0);
    awning.rotation.x = 0.18;
    group.add(awning);
    return;
  }

  if (entity.kind === 'well') {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.4, 1.1, 12), stone);
    ring.position.y = 0.55;
    group.add(ring);
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(1.05, 12),
      mat('#2f8aa8', 0.12, 0.25, {}, style)
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.92;
    group.add(water);
    [-1.1, 1.1].forEach((px) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), wood);
      post.position.set(px, 1.9, 0);
      group.add(post);
    });
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.85, 1.1, 4), roof);
    cap.position.y = 3.2;
    cap.rotation.y = Math.PI / 4;
    group.add(cap);
    return;
  }

  if (entity.kind === 'scifi_dome') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 6.2, 1.2, 16),
      mat('#434e5c', 0.45, 0.65, {}, style)
    );
    base.position.y = 0.6;
    group.add(base);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(5.2, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshPhysicalMaterial({
        color: '#a9d8ea',
        roughness: 0.18,
        metalness: 0.1,
        transparent: true,
        opacity: 0.55,
      })
    );
    dome.position.y = 1.0;
    group.add(dome);
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.4, 2.6, 12),
      mat('#d2d8e0', 0.35, 0.55, {}, style)
    );
    core.position.y = 2.0;
    group.add(core);
    const airlock = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 2.2, 2.6),
      mat('#5e6b7c', 0.4, 0.72, {}, style)
    );
    airlock.position.set(0, 1.4, 4.9);
    group.add(airlock);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 10, 10),
      mat('#38d9f5', 0.2, 0.2, { emissive: '#22c2e8', emissiveIntensity: 1.8 })
    );
    beacon.position.y = 6.3;
    group.add(beacon);
    return;
  }

  if (entity.kind === 'skyscraper') {
    const towerMat = mat('#1d2736', 0.32, 0.65, {
      map: textures.windowGridMap,
      emissive: '#1e425e',
      emissiveMap: textures.windowGridMap,
      emissiveIntensity: 0.9,
    }, style);
    const main = new THREE.Mesh(new THREE.BoxGeometry(7.2, 26, 7.2), towerMat);
    main.position.y = 13;
    group.add(main);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(5.2, 6, 5.2), towerMat);
    crown.position.y = 29;
    group.add(crown);
    const neonRing = new THREE.Mesh(
      new THREE.BoxGeometry(7.5, 0.45, 7.5),
      mat(entity.color || '#22d3ee', 0.2, 0.4, { emissive: entity.color || '#22d3ee', emissiveIntensity: 2.0 })
    );
    neonRing.position.y = 25.8;
    group.add(neonRing);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 8, 8), metal);
    spire.position.y = 35.5;
    group.add(spire);
    return;
  }

  // Fallback wall segment / generic landmark
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 4.5, 1.5), stone);
  wall.position.y = 2.25;
  group.add(wall);
  for (let i = -3; i <= 3; i += 2) {
    const merlon = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.6), darkStone);
    merlon.position.set(i, 5.05, 0);
    group.add(merlon);
  }
}

function buildInteractive(
  group: THREE.Group,
  entity: WorldEntity,
  textures: ProceduralTexturePack,
  style: WorldStyle,
  animParts: BuiltEntityRef['animParts']
) {
  const wood = mat('#7b4d2a', 0.72, 0.08, { map: textures.woodMap }, style);
  const gold = mat('#e5b145', 0.26, 0.9, { emissive: '#a16b14', emissiveIntensity: 0.2 }, style);
  const stone = mat('#7a808a', 0.85, 0.06, { map: textures.stoneMap }, style);

  if (entity.kind === 'chest') {
    addShadowDisc(group, 1.1, textures.contactShadowMap);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 1.05), wood);
    box.position.y = 0.42;
    group.add(box);
    const bandL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 1.12), gold);
    bandL.position.set(-0.5, 0.45, 0);
    group.add(bandL);
    const bandR = bandL.clone();
    bandR.position.x = 0.5;
    group.add(bandR);

    const hinge = new THREE.Group();
    hinge.position.set(0, 0.85, -0.5);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.4, 1.08), wood);
    lid.position.set(0, 0.2, 0.5);
    hinge.add(lid);
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.16), gold);
    clasp.position.set(0, 0.06, 1.04);
    hinge.add(clasp);
    if (entity.opened) hinge.rotation.x = -1.65;
    group.add(hinge);
    animParts.hinge = hinge;

    const glow = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28),
      mat('#ffd45e', 0.15, 0.5, { emissive: '#ffb82e', emissiveIntensity: 1.8 })
    );
    glow.position.y = 0.78;
    glow.visible = !entity.opened;
    group.add(glow);
    animParts.crystal = glow;
    return;
  }

  if (entity.kind === 'door') {
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.6, 0.6), stone);
    frameL.position.set(-1.35, 1.8, 0);
    group.add(frameL);
    const frameR = frameL.clone();
    frameR.position.x = 1.35;
    group.add(frameR);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.55, 0.75), stone);
    lintel.position.set(0, 3.65, 0);
    group.add(lintel);

    const hinge = new THREE.Group();
    hinge.position.set(-1.1, 0, 0);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.35, 0.24), wood);
    panel.position.set(1.1, 1.68, 0);
    hinge.add(panel);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), gold);
    handle.position.set(1.9, 1.6, 0.2);
    hinge.add(handle);
    if (entity.opened) hinge.rotation.y = -Math.PI * 0.52;
    group.add(hinge);
    animParts.hinge = hinge;
    return;
  }

  if (entity.kind === 'sign') {
    addShadowDisc(group, 0.7, textures.contactShadowMap);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.22), wood);
    post.position.y = 1.1;
    group.add(post);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.85, 0.14), wood);
    board.position.set(0, 1.9, 0.06);
    group.add(board);
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.6, 0.05),
      mat('#d4c29a', 0.9, 0.0, {}, style)
    );
    plaque.position.set(0, 1.9, 0.14);
    group.add(plaque);
    return;
  }

  if (entity.kind === 'switch') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 0.5, 8), stone);
    base.position.y = 0.25;
    group.add(base);
    const obelisk = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.4, 0.65), stone);
    obelisk.position.y = 1.65;
    group.add(obelisk);
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42),
      mat(entity.activated ? '#46e3b7' : '#d69e42', 0.2, 0.3, {
        emissive: entity.activated ? '#2cd6a5' : '#b8771a',
        emissiveIntensity: entity.activated ? 2.0 : 0.8,
      })
    );
    orb.position.y = 3.25;
    group.add(orb);
    animParts.coreGlow = orb;
    return;
  }

  if (entity.kind === 'portal') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.0, 0.5, 10), stone);
    base.position.y = 0.25;
    group.add(base);
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.32, 10, 24), stone);
    outerRing.position.y = 2.6;
    group.add(outerRing);

    const ringA = new THREE.Mesh(
      new THREE.TorusGeometry(1.72, 0.09, 8, 28),
      mat('#4bd5f5', 0.2, 0.4, { emissive: '#22bce8', emissiveIntensity: 2.0 })
    );
    ringA.position.y = 2.6;
    group.add(ringA);
    animParts.ringA = ringA;

    const ringB = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.08, 8, 24),
      mat('#f5b351', 0.2, 0.4, { emissive: '#e59a38', emissiveIntensity: 1.6 })
    );
    ringB.position.y = 2.6;
    group.add(ringB);
    animParts.ringB = ringB;
    return;
  }

  if (entity.kind === 'campfire') {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), stone);
      r.position.set(Math.cos(a) * 0.85, 0.16, Math.sin(a) * 0.85);
      group.add(r);
    }
    const log1 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.35, 6), wood);
    log1.rotation.z = Math.PI / 2;
    log1.rotation.y = 0.4;
    log1.position.y = 0.2;
    group.add(log1);
    const log2 = log1.clone();
    log2.rotation.y = -0.8;
    group.add(log2);

    const flame = new THREE.Group();
    const f1 = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 1.15, 7),
      mat('#ff8c24', 0.2, 0, { emissive: '#ff6a00', emissiveIntensity: 2.2 })
    );
    f1.position.y = 0.68;
    flame.add(f1);
    const f2 = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.72, 6),
      mat('#ffe27a', 0.2, 0, { emissive: '#ffd23f', emissiveIntensity: 2.5 })
    );
    f2.position.y = 0.54;
    flame.add(f2);
    group.add(flame);
    animParts.flame = flame;
    return;
  }

  if (entity.kind === 'save_beacon') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.2, 0.45, 6), stone);
    base.position.y = 0.22;
    group.add(base);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.55, 2.3, 6), stone);
    pillar.position.y = 1.4;
    group.add(pillar);
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45),
      mat('#f5b351', 0.15, 0.45, { emissive: '#e59a38', emissiveIntensity: 1.9 })
    );
    shard.position.y = 3.15;
    group.add(shard);
    animParts.crystal = shard;
    return;
  }

  // Crystal / collectible
  addShadowDisc(group, 0.65, textures.contactShadowMap);
  const shard = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.56),
    new THREE.MeshPhysicalMaterial({
      color: entity.color || '#57e3f5',
      roughness: 0.12,
      metalness: 0.2,
      emissive: entity.color || '#1ebed9',
      emissiveIntensity: 1.4,
      clearcoat: 1.0,
    })
  );
  shard.scale.set(0.75, 1.45, 0.75);
  shard.position.y = 1.15;
  group.add(shard);
  animParts.crystal = shard;
  if (entity.collected) group.visible = false;
}

function buildNpcOrCreature(
  group: THREE.Group,
  entity: WorldEntity,
  textures: ProceduralTexturePack,
  style: WorldStyle,
  animParts: BuiltEntityRef['animParts']
) {
  if (entity.kind === 'dragon') {
    const crimson = mat(entity.color || '#a12f28', 0.55, 0.2, {}, style);
    const belly = mat('#d9934c', 0.72, 0.1, {}, style);
    const horn = mat('#d4cbb8', 0.45, 0.25, {}, style);
    const eye = mat('#ffcc38', 0.2, 0.2, { emissive: '#ff9d00', emissiveIntensity: 2.2 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.7, 4.2), crimson);
    body.position.y = 1.6;
    group.add(body);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 3.6), belly);
    chest.position.set(0, 0.7, 0.1);
    group.add(chest);

    const neck = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 2.2), crimson);
    neck.position.set(0, 2.45, 2.5);
    neck.rotation.x = -0.45;
    group.add(neck);

    const head = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.0, 1.85), crimson);
    head.position.set(0, 3.05, 3.65);
    group.add(head);

    [-0.45, 0.45].forEach((hx) => {
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.1, 6), horn);
      h.position.set(hx, 3.7, 3.05);
      h.rotation.x = -0.75;
      group.add(h);
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), eye);
      e.position.set(hx * 1.15, 3.15, 4.35);
      group.add(e);
    });

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.65, 4.5, 6), crimson);
    tail.rotation.x = -Math.PI * 0.52;
    tail.position.set(0, 1.45, -4.1);
    group.add(tail);
    animParts.tail = tail;

    const wings: THREE.Object3D[] = [];
    [-1, 1].forEach((side) => {
      const wingPivot = new THREE.Group();
      wingPivot.position.set(side * 1.0, 2.25, 0.4);
      const spar = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.24, 0.5), crimson);
      spar.position.set(side * 2.3, 0, 0);
      wingPivot.add(spar);
      const membrane = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 0.1, 2.6),
        mat('#7a221d', 0.8, 0.05, {}, style)
      );
      membrane.position.set(side * 2.2, -0.06, -1.1);
      wingPivot.add(membrane);
      group.add(wingPivot);
      wings.push(wingPivot);
    });
    animParts.wings = wings;
    return;
  }

  if (entity.kind === 'golem') {
    addShadowDisc(group, 1.25, textures.contactShadowMap);
    const rock = mat(entity.color || '#5d6673', 0.88, 0.15, {}, style);
    const core = mat('#4de0c5', 0.2, 0.3, { emissive: '#22c7aa', emissiveIntensity: 1.9 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.5, 1.05), rock);
    torso.position.y = 1.65;
    group.add(torso);
    const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), core);
    chestCore.position.set(0, 1.7, 0.52);
    group.add(chestCore);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.72, 0.75), rock);
    head.position.y = 2.75;
    group.add(head);

    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.55, 0.58), rock);
    lArm.position.set(-1.12, 1.5, 0);
    group.add(lArm);
    const rArm = lArm.clone();
    rArm.position.x = 1.12;
    group.add(rArm);
    const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.95, 0.65), rock);
    lLeg.position.set(-0.44, 0.48, 0);
    group.add(lLeg);
    const rLeg = lLeg.clone();
    rLeg.position.x = 0.44;
    group.add(rLeg);

    animParts.leftArm = lArm;
    animParts.rightArm = rArm;
    animParts.leftLeg = lLeg;
    animParts.rightLeg = rLeg;
    return;
  }

  // Humanoid NPC or Enemy
  addShadowDisc(group, 0.72, textures.contactShadowMap);
  const roleColors: Record<string, string> = {
    quest_giver: '#c98e2c',
    merchant: '#2f827c',
    guard: '#596b82',
    companion: '#4973a8',
    villager: '#6b7d4e',
    enemy: '#5c2632',
    animal: '#8a6845',
  };
  const bodyColor = entity.color || roleColors[entity.kind] || '#6b7d4e';
  const skin = entity.kind === 'enemy' ? mat('#4f4854', 0.85, 0.08) : mat('#d9b28e', 0.75, 0.02);
  const cloth = mat(bodyColor, 0.78, entity.kind === 'guard' ? 0.45 : 0.05, {}, style);
  const pants = mat('#2e333c', 0.86, 0.05, {}, style);

  const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.24), pants);
  lLeg.position.set(-0.16, 0.36, 0);
  group.add(lLeg);
  const rLeg = lLeg.clone();
  rLeg.position.x = 0.16;
  group.add(rLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.78, 0.36), cloth);
  torso.position.y = 1.08;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skin);
  head.position.y = 1.72;
  group.add(head);

  const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.66, 0.2), cloth);
  lArm.position.set(-0.44, 1.06, 0);
  group.add(lArm);
  const rArm = lArm.clone();
  rArm.position.x = 0.44;
  group.add(rArm);

  if (entity.kind === 'quest_giver') {
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.48, 8), cloth);
    hat.position.y = 2.15;
    group.add(hat);
    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18),
      mat('#f5b351', 0.2, 0.4, { emissive: '#e59a38', emissiveIntensity: 2.0 })
    );
    marker.position.y = 2.75;
    group.add(marker);
    animParts.crystal = marker;
  } else if (entity.kind === 'guard') {
    const helm = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.26, 0.48),
      mat('#8f99a6', 0.32, 0.85)
    );
    helm.position.y = 1.92;
    group.add(helm);
    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), mat('#8a623f', 0.8, 0.1));
    spear.position.set(0.55, 1.3, 0.18);
    group.add(spear);
  } else if (entity.kind === 'enemy') {
    [-0.1, 0.1].forEach((ex) => {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 6, 6),
        mat('#ff4d4d', 0.2, 0, { emissive: '#ff2424', emissiveIntensity: 2.5 })
      );
      eye.position.set(ex, 1.75, 0.22);
      group.add(eye);
    });
  }

  animParts.leftLeg = lLeg;
  animParts.rightLeg = rLeg;
  animParts.leftArm = lArm;
  animParts.rightArm = rArm;
}

function buildVehicle(
  group: THREE.Group,
  entity: WorldEntity,
  textures: ProceduralTexturePack,
  style: WorldStyle,
  animParts: BuiltEntityRef['animParts']
) {
  const paint = mat(entity.color || '#c95b3c', 0.28, 0.72, {}, style);
  const darkMetal = mat('#2a303a', 0.45, 0.65, {}, style);
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#9ad0ea',
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.62,
  });
  const wood = mat('#7a5232', 0.78, 0.05, { map: textures.woodMap }, style);

  if (entity.kind === 'boat') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.7, 5.2), wood);
    hull.position.y = 0.35;
    group.add(hull);
    const prow = new THREE.Mesh(new THREE.ConeGeometry(1.48, 2.2, 4), wood);
    prow.rotation.x = Math.PI / 2;
    prow.rotation.z = Math.PI / 4;
    prow.scale.set(1, 1, 0.35);
    prow.position.set(0, 0.35, 3.6);
    group.add(prow);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 8), wood);
    mast.position.set(0, 2.2, 0.3);
    group.add(mast);
    const sail = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.1, 0.08),
      mat('#ebe2cf', 0.9, 0.0)
    );
    sail.position.set(0, 2.5, 0.1);
    group.add(sail);
    return;
  }

  if (entity.kind === 'spaceship' || entity.kind === 'aircraft') {
    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 5.2), mat('#ccd4de', 0.28, 0.8));
    fuselage.position.y = 1.2;
    group.add(fuselage);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.22, 1.8), paint);
    wings.position.set(0, 1.15, -0.3);
    group.add(wings);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 2.0), glass);
    canopy.position.set(0, 1.95, 0.6);
    group.add(canopy);
    const thruster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.7, 0.8, 12),
      mat('#38d9f5', 0.2, 0.3, { emissive: '#22c2e8', emissiveIntensity: 2.0 })
    );
    thruster.rotation.x = Math.PI / 2;
    thruster.position.set(0, 1.2, -2.7);
    group.add(thruster);
    return;
  }

  if (entity.kind === 'motorcycle') {
    addShadowDisc(group, 1.3, textures.contactShadowMap);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 2.2), paint);
    frame.position.y = 0.78;
    group.add(frame);
    const wheels: THREE.Object3D[] = [];
    [-0.95, 0.95].forEach((wz) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.28, 14), darkMetal);
      w.rotation.z = Math.PI / 2;
      w.position.set(0, 0.45, wz);
      group.add(w);
      wheels.push(w);
    });
    const handle = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.12), darkMetal);
    handle.position.set(0, 1.25, 0.72);
    group.add(handle);
    animParts.wheels = wheels;
    return;
  }

  // Car
  addShadowDisc(group, 2.1, textures.contactShadowMap);
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.78, 4.4), paint);
  chassis.position.y = 0.78;
  group.add(chassis);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 2.1), glass);
  cabin.position.set(0, 1.48, -0.2);
  group.add(cabin);
  const wheels: THREE.Object3D[] = [];
  [[-1.08, 1.3], [1.08, 1.3], [-1.08, -1.3], [1.08, -1.3]].forEach(([wx, wz]) => {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.34, 14), darkMetal);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, 0.44, wz);
    group.add(w);
    wheels.push(w);
  });
  const headlightMat = mat('#fff2b2', 0.2, 0, { emissive: '#ffd966', emissiveIntensity: 1.8 });
  [-0.72, 0.72].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.12), headlightMat);
    hl.position.set(hx, 0.85, 2.22);
    group.add(hl);
  });
  animParts.wheels = wheels;
}

export function buildPlayerAvatar(textures: ProceduralTexturePack): {
  group: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  sword: THREE.Object3D;
  cape: THREE.Object3D;
} {
  const group = new THREE.Group();
  addShadowDisc(group, 0.78, textures.contactShadowMap);

  const armor = mat('#4e647d', 0.36, 0.72);
  const cloth = mat('#1d2530', 0.86, 0.08);
  const capeMat = mat('#b54231', 0.82, 0.05, { side: THREE.DoubleSide });
  const skin = mat('#d9b28e', 0.72, 0.02);
  const gold = mat('#e5b145', 0.25, 0.9);

  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.76, 0.26), cloth);
  leftLeg.position.set(-0.16, 0.38, 0);
  group.add(leftLeg);

  const rightLeg = leftLeg.clone();
  rightLeg.position.x = 0.16;
  group.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.82, 0.38), armor);
  torso.position.y = 1.12;
  group.add(torso);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.12, 0.41), gold);
  belt.position.y = 0.8;
  group.add(belt);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skin);
  head.position.y = 1.76;
  group.add(head);

  const helm = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.22, 0.48), armor);
  helm.position.y = 1.92;
  group.add(helm);

  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.68, 0.22), armor);
  leftArm.position.set(-0.46, 1.12, 0);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.46, 1.38, 0);
  const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.68, 0.22), armor);
  rArmMesh.position.y = -0.26;
  rightArm.add(rArmMesh);

  const sword = new THREE.Group();
  sword.position.set(0, -0.58, 0.28);
  const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), gold);
  sword.add(hilt);
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.06, 1.25),
    mat('#cbd5e1', 0.18, 0.92)
  );
  blade.position.z = 0.65;
  sword.add(blade);
  rightArm.add(sword);
  group.add(rightArm);

  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.15, 0.06), capeMat);
  cape.position.set(0, 1.05, -0.24);
  cape.rotation.x = 0.14;
  group.add(cape);

  enableShadows(group, true, true);
  return { group, leftLeg, rightLeg, leftArm, rightArm, sword, cape };
}
