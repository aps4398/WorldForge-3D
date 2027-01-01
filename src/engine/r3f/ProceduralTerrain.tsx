import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TerrainConfig, WorldStyle } from '../../types/world';
import {
  getRiverCenterZ,
  getSeededRandom,
  getTerrainHeight,
  getTerrainSlope,
} from '../noise';

interface ProceduralTerrainProps {
  terrain: TerrainConfig;
  style?: WorldStyle;
  segments?: number;
  vegetationScale?: number;
  castShadows?: boolean;
  showLandmarkCastle?: boolean;
}

const _dummy = new THREE.Object3D();
const _cA = new THREE.Color();
const _cB = new THREE.Color();

export function ProceduralTerrain({
  terrain,
  style = 'fantasy',
  segments = 96,
  vegetationScale = 0.85,
  castShadows = true,
  showLandmarkCastle = true,
}: ProceduralTerrainProps) {
  const waterRef = useRef<THREE.Mesh | null>(null);
  const trunksRef = useRef<THREE.InstancedMesh | null>(null);
  const lowerCanopyRef = useRef<THREE.InstancedMesh | null>(null);
  const upperCanopyRef = useRef<THREE.InstancedMesh | null>(null);
  const rocksRef = useRef<THREE.InstancedMesh | null>(null);

  const flatShading = style === 'low-poly' || style === 'pixel-3d';

  // Procedural terrain geometry with mountains, valleys, island falloff, and carved river
  const terrainGeo = useMemo(() => {
    const totalSize = terrain.size * 1.35;
    const geo = new THREE.PlaneGeometry(totalSize, totalSize, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const grassCol = new THREE.Color(terrain.grassColor);
    const rockCol = new THREE.Color(terrain.rockColor);
    const sandCol = new THREE.Color(terrain.sandColor);
    const snowCol = new THREE.Color(terrain.snowColor);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z, terrain);
      pos.setY(i, y);

      const slope = getTerrainSlope(x, z, terrain);
      if (y < terrain.waterLevel + 1.3) {
        tmp.copy(sandCol);
      } else if (y > terrain.maxHeight * 0.7) {
        const st = Math.min(1, (y - terrain.maxHeight * 0.7) / (terrain.maxHeight * 0.25));
        tmp.copy(rockCol).lerp(snowCol, st);
      } else if (slope > 0.4) {
        tmp.copy(grassCol).lerp(rockCol, Math.min(1, (slope - 0.4) * 2.2));
      } else {
        tmp.copy(grassCol);
        const organic = Math.sin(x * 0.14) * Math.cos(z * 0.14) * 0.06;
        tmp.offsetHSL(0, 0, organic);
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, [terrain, segments]);

  useEffect(() => {
    return () => {
      terrainGeo.dispose();
    };
  }, [terrainGeo]);

  // Procedural scatter positions for instanced pine groves & boulders
  const { treeData, rockData, leafColor } = useMemo(() => {
    const rng = getSeededRandom(terrain.seed + 77);
    const maxTrees = Math.floor(terrain.treeDensity * 180 * vegetationScale);
    const maxRocks = Math.floor(terrain.rockDensity * 80 * vegetationScale);
    const half = terrain.size * 0.45;

    const validSpot = (x: number, z: number) => {
      const y = getTerrainHeight(x, z, terrain);
      if (y < terrain.waterLevel + 1.0 || y > terrain.maxHeight * 0.72) return null;
      if (getTerrainSlope(x, z, terrain) > 0.55) return null;
      if (terrain.hasRiver && Math.abs(z - getRiverCenterZ(x, terrain)) < 7.8) return null;
      if (Math.hypot(x + 24, z + 40) < 16) return null; // Keep castle plateau clear
      if (Math.hypot(x, z - 20) < 11) return null; // Keep center vista open
      return y;
    };

    const trees: { x: number; y: number; z: number; s: number; rot: number; tint: number }[] = [];
    for (let i = 0; i < maxTrees * 3 && trees.length < maxTrees; i++) {
      const x = (rng() - 0.5) * half * 2;
      const z = (rng() - 0.5) * half * 2;
      const y = validSpot(x, z);
      if (y !== null) {
        trees.push({
          x,
          y,
          z,
          s: 0.75 + rng() * 0.65,
          rot: rng() * Math.PI * 2,
          tint: (rng() - 0.5) * 0.14,
        });
      }
    }

    const rocks: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; tint: number }[] = [];
    for (let i = 0; i < maxRocks * 3 && rocks.length < maxRocks; i++) {
      const x = (rng() - 0.5) * half * 2;
      const z = (rng() - 0.5) * half * 2;
      const y = validSpot(x, z);
      if (y !== null) {
        rocks.push({
          x,
          y,
          z,
          sx: 0.7 + rng() * 1.4,
          sy: 0.5 + rng() * 0.9,
          sz: 0.7 + rng() * 1.3,
          rot: rng() * Math.PI * 2,
          tint: (rng() - 0.5) * 0.14,
        });
      }
    }

    const lc =
      terrain.primaryBiome === 'desert' || terrain.primaryBiome === 'wasteland'
        ? '#707341'
        : terrain.primaryBiome === 'tundra' || terrain.primaryBiome === 'alpine'
          ? '#325a4e'
          : terrain.primaryBiome === 'cyber'
            ? '#244859'
            : '#2f6134';

    return { treeData: trees, rockData: rocks, leafColor: lc };
  }, [terrain, vegetationScale]);

  useEffect(() => {
    const baseLeaf = new THREE.Color(leafColor);
    if (trunksRef.current && lowerCanopyRef.current && upperCanopyRef.current) {
      treeData.forEach((p, idx) => {
        _dummy.position.set(p.x, p.y + 1.15 * p.s, p.z);
        _dummy.rotation.set(0, p.rot, 0);
        _dummy.scale.setScalar(p.s);
        _dummy.updateMatrix();
        trunksRef.current!.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(p.x, p.y + 3.4 * p.s, p.z);
        _dummy.updateMatrix();
        lowerCanopyRef.current!.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(p.x, p.y + 5.2 * p.s, p.z);
        _dummy.updateMatrix();
        upperCanopyRef.current!.setMatrixAt(idx, _dummy.matrix);

        _cA.copy(baseLeaf).offsetHSL(p.tint * 0.25, p.tint * 0.3, p.tint * 0.45);
        lowerCanopyRef.current!.setColorAt(idx, _cA);
        _cB.copy(_cA).offsetHSL(0, 0, 0.06);
        upperCanopyRef.current!.setColorAt(idx, _cB);
      });
      trunksRef.current.instanceMatrix.needsUpdate = true;
      lowerCanopyRef.current.instanceMatrix.needsUpdate = true;
      upperCanopyRef.current.instanceMatrix.needsUpdate = true;
      if (lowerCanopyRef.current.instanceColor) lowerCanopyRef.current.instanceColor.needsUpdate = true;
      if (upperCanopyRef.current.instanceColor) upperCanopyRef.current.instanceColor.needsUpdate = true;
      trunksRef.current.computeBoundingSphere();
      lowerCanopyRef.current.computeBoundingSphere();
      upperCanopyRef.current.computeBoundingSphere();
    }

    if (rocksRef.current) {
      const baseRock = new THREE.Color(terrain.rockColor);
      rockData.forEach((p, idx) => {
        _dummy.position.set(p.x, p.y + p.sy * 0.25, p.z);
        _dummy.rotation.set(p.rot * 0.3, p.rot, 0);
        _dummy.scale.set(p.sx, p.sy, p.sz);
        _dummy.updateMatrix();
        rocksRef.current!.setMatrixAt(idx, _dummy.matrix);
        _cA.copy(baseRock).offsetHSL(0, 0, p.tint);
        rocksRef.current!.setColorAt(idx, _cA);
      });
      rocksRef.current.instanceMatrix.needsUpdate = true;
      if (rocksRef.current.instanceColor) rocksRef.current.instanceColor.needsUpdate = true;
      rocksRef.current.computeBoundingSphere();
    }
  }, [treeData, rockData, leafColor, terrain.rockColor]);

  // Castle landmark seated flush on northern ridge
  const castleY = useMemo(
    () => getTerrainHeight(-24, -40, terrain),
    [terrain]
  );

  useFrame(({ clock }) => {
    if (waterRef.current) {
      waterRef.current.position.y =
        terrain.waterLevel + Math.sin(clock.elapsedTime * 1.1) * 0.12;
    }
  });

  return (
    <group>
      {/* Procedural Mountains / Valleys / Riverbed Terrain */}
      <mesh geometry={terrainGeo} receiveShadow>
        <meshStandardMaterial
          vertexColors
          roughness={style === 'cartoon' ? 0.86 : 0.92}
          metalness={0.04}
          flatShading={flatShading}
        />
      </mesh>

      {/* River & Ocean Water Plane */}
      <mesh
        ref={waterRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, terrain.waterLevel, 0]}
        receiveShadow
      >
        <planeGeometry args={[terrain.size * 3.8, terrain.size * 3.8, 32, 32]} />
        <meshPhysicalMaterial
          color={terrain.waterColor}
          roughness={0.14}
          metalness={0.18}
          transparent
          opacity={0.82}
          clearcoat={0.85}
          clearcoatRoughness={0.12}
        />
      </mesh>

      {/* Instanced Composite Trees */}
      {treeData.length > 0 && (
        <group>
          <instancedMesh
            ref={trunksRef}
            args={[undefined, undefined, treeData.length]}
            castShadow={castShadows}
          >
            <cylinderGeometry args={[0.24, 0.36, 2.6, 6]} />
            <meshStandardMaterial color="#5c4028" roughness={0.92} flatShading={flatShading} />
          </instancedMesh>
          <instancedMesh
            ref={lowerCanopyRef}
            args={[undefined, undefined, treeData.length]}
            castShadow={castShadows}
            receiveShadow
          >
            <coneGeometry args={[2.15, 3.6, 7]} />
            <meshStandardMaterial color="#ffffff" roughness={0.86} flatShading={flatShading} />
          </instancedMesh>
          <instancedMesh
            ref={upperCanopyRef}
            args={[undefined, undefined, treeData.length]}
            castShadow={castShadows}
          >
            <coneGeometry args={[1.55, 3.1, 7]} />
            <meshStandardMaterial color="#ffffff" roughness={0.84} flatShading={flatShading} />
          </instancedMesh>
        </group>
      )}

      {/* Instanced Boulders */}
      {rockData.length > 0 && (
        <instancedMesh
          ref={rocksRef}
          args={[undefined, undefined, rockData.length]}
          castShadow={castShadows}
          receiveShadow
        >
          <dodecahedronGeometry args={[1.0, 0]} />
          <meshStandardMaterial color="#ffffff" roughness={0.92} metalness={0.05} flatShading />
        </instancedMesh>
      )}

      {/* Focal Ridge Silhouette (Composite Castle Keep or Sci-Fi Dome) */}
      {showLandmarkCastle && (
        style === 'cyberpunk' ? (
          <group position={[-20, castleY, -34]}>
            <mesh position={[0, 13, 0]} castShadow receiveShadow>
              <boxGeometry args={[8, 26, 8]} />
              <meshStandardMaterial color="#182230" roughness={0.3} metalness={0.75} />
            </mesh>
            <mesh position={[0, 26.2, 0]}>
              <boxGeometry args={[8.4, 0.5, 8.4]} />
              <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={2} />
            </mesh>
            <mesh position={[12, 9, 4]} castShadow receiveShadow>
              <boxGeometry args={[6.5, 18, 6.5]} />
              <meshStandardMaterial color="#1c2838" roughness={0.32} metalness={0.72} />
            </mesh>
          </group>
        ) : style === 'sci-fi' ? (
          <group position={[-20, castleY, -34]}>
            <mesh position={[0, 0.8, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[7.4, 8, 1.6, 18]} />
              <meshStandardMaterial color="#434e5c" roughness={0.45} metalness={0.65} />
            </mesh>
            <mesh position={[0, 1.2, 0]}>
              <sphereGeometry args={[7, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
              <meshPhysicalMaterial
                color="#a9d8ea"
                roughness={0.18}
                metalness={0.1}
                transparent
                opacity={0.55}
              />
            </mesh>
            <mesh position={[0, 8.3, 0]}>
              <sphereGeometry args={[0.6, 10, 10]} />
              <meshStandardMaterial color="#38d9f5" emissive="#22c2e8" emissiveIntensity={1.8} />
            </mesh>
          </group>
        ) : (
          <group position={[-24, castleY, -40]} rotation={[0, 0.14, 0]}>
            <mesh position={[0, 1.1, 0]} castShadow receiveShadow>
              <boxGeometry args={[16, 2.2, 16]} />
              <meshStandardMaterial color="#525760" roughness={0.88} metalness={0.12} flatShading={flatShading} />
            </mesh>
            <mesh position={[0, 7.5, -1.2]} castShadow receiveShadow>
              <boxGeometry args={[8.5, 11, 8.5]} />
              <meshStandardMaterial color="#8f949c" roughness={0.84} metalness={0.08} flatShading={flatShading} />
            </mesh>
            <mesh position={[0, 15.6, -1.2]} rotation={[0, Math.PI / 4, 0]} castShadow>
              <coneGeometry args={[6.4, 5.2, 4]} />
              <meshStandardMaterial color="#7d372b" roughness={0.72} metalness={0.08} flatShading={flatShading} />
            </mesh>
            {[[-6.8, -6.8], [6.8, -6.8], [-6.8, 6.8], [6.8, 6.8]].map(([cx, cz], i) => (
              <group key={i} position={[cx, 0, cz]}>
                <mesh position={[0, 7.2, 0]} castShadow receiveShadow>
                  <cylinderGeometry args={[2.0, 2.25, 10.5, 10]} />
                  <meshStandardMaterial color="#8f949c" roughness={0.84} flatShading={flatShading} />
                </mesh>
                <mesh position={[0, 14.3, 0]} castShadow>
                  <coneGeometry args={[2.7, 3.8, 10]} />
                  <meshStandardMaterial color="#7d372b" roughness={0.72} flatShading={flatShading} />
                </mesh>
              </group>
            ))}
          </group>
        )
      )}
    </group>
  );
}
