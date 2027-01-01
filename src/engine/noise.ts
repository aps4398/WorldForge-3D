import { TerrainConfig } from '../types/world';

// Deterministic hash-based 2D value noise + FBM
function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function noise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);

  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += noise2D(x * freq, z * freq, seed + i * 97) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    freq *= 2.02;
  }
  return value / norm;
}

export function getRiverCenterX(z: number, terrain: TerrainConfig): number {
  return Math.sin(z * 0.04 + terrain.seed * 0.01) * 18 + (terrain.riverOffset || 0) - z * 0.1;
}

export function getRiverCenterZ(x: number, terrain: TerrainConfig): number {
  return -6 + Math.sin(x * 0.045 + terrain.seed * 0.015) * 9 + x * 0.08;
}

export function sampleSculptDelta(x: number, z: number, terrain: TerrainConfig): number {
  if (!terrain.sculptDeltas) return 0;
  const cellSize = 8;
  const gx = x / cellSize;
  const gz = z / cellSize;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = smoothstep(gx - ix);
  const fz = smoothstep(gz - iz);

  const d00 = terrain.sculptDeltas[`${ix},${iz}`] ?? 0;
  const d10 = terrain.sculptDeltas[`${ix + 1},${iz}`] ?? 0;
  const d01 = terrain.sculptDeltas[`${ix},${iz + 1}`] ?? 0;
  const d11 = terrain.sculptDeltas[`${ix + 1},${iz + 1}`] ?? 0;

  return d00 + (d10 - d00) * fx + (d01 - d00) * fz + (d00 - d10 - d01 + d11) * fx * fz;
}

export function getTerrainHeight(x: number, z: number, terrain: TerrainConfig): number {
  const half = terrain.size * 0.5;
  const scale = 0.016 * (0.65 + terrain.roughness * 0.55);

  const baseNoise = fbm2D(x * scale, z * scale, terrain.seed, 4);
  const detailNoise = fbm2D(x * scale * 2.7, z * scale * 2.7, terrain.seed + 511, 2);

  let h = (baseNoise * 0.8 + detailNoise * 0.2) * terrain.maxHeight;

  // Flatten center village plaza for clear sightlines and grounded spawn
  const distFromCenter = Math.hypot(x, z - 20);
  if (distFromCenter < 34) {
    const t = Math.max(0, 1 - distFromCenter / 34);
    const flatHeight = Math.max(terrain.waterLevel + 3.2, terrain.maxHeight * 0.24);
    h = h * (1 - t * t * 0.82) + flatHeight * (t * t * 0.82);
  }

  // Slight northern ridge for castle drama
  const castleDist = Math.hypot(x + 24, z + 40);
  if (castleDist < 24 && terrain.maxHeight >= 10) {
    const ct = Math.max(0, 1 - castleDist / 24);
    h = Math.max(h, terrain.waterLevel + 7.2 * smoothstep(ct) + 3.5);
    // Flatten castle foundation plateau
    if (castleDist < 12) {
      const plateau = terrain.waterLevel + 9.2;
      h = h * 0.15 + plateau * 0.85;
    }
  }

  // Dramatic outer mountain ring for natural outdoor framing
  const radial = Math.hypot(x, z) / half;
  if (terrain.hasIslandFalloff) {
    // Island rises into coastal hills, drops smoothly into ocean beyond 0.72
    if (radial > 0.62) {
      const ridge = Math.sin(Math.min(1, (radial - 0.62) / 0.26) * Math.PI);
      const peakNoise = fbm2D(x * 0.04, z * 0.04, terrain.seed + 99, 2);
      h += ridge * peakNoise * (terrain.maxHeight * 0.55) * (z < 12 ? 1.1 : 0.4);
    }
    if (radial > 0.78) {
      const falloff = smoothstep(Math.min(1, (radial - 0.78) / 0.34));
      h = h * (1 - falloff) + (terrain.waterLevel - 6.5) * falloff;
    }
  } else {
    // Natural outer ridge framing without hard box walls
    if (radial > 0.74) {
      const rise = smoothstep(Math.min(1, (radial - 0.74) / 0.36));
      const mountain = fbm2D(x * 0.032, z * 0.032, terrain.seed + 233, 3);
      h += rise * (terrain.maxHeight * 0.95) * (0.45 + mountain * 0.95);
    }
  }

  // Carve winding east-west river when enabled
  if (terrain.hasRiver) {
    const rz = getRiverCenterZ(x, terrain);
    const rDist = Math.abs(z - rz);
    const riverWidth = 8.5;
    if (rDist < riverWidth && Math.abs(x) < half * 0.88) {
      const rt = 1 - rDist / riverWidth;
      const depth = smoothstep(rt) * 4.6;
      const riverBed = terrain.waterLevel - 2.1;
      h = Math.min(h, Math.max(riverBed, h - depth * 1.45));
      // Keep southern village bridge crossing slightly gentler
      if (Math.abs(x + 8) < 4 && Math.abs(z - rz) < riverWidth) {
        h = Math.min(h, riverBed + 0.5);
      }
    }
  }

  h += sampleSculptDelta(x, z, terrain);
  return h;
}

export function getTerrainSlope(x: number, z: number, terrain: TerrainConfig): number {
  const eps = 1.5;
  const hx = getTerrainHeight(x + eps, z, terrain) - getTerrainHeight(x - eps, z, terrain);
  const hz = getTerrainHeight(x, z + eps, terrain) - getTerrainHeight(x, z - eps, terrain);
  return Math.hypot(hx, hz) / (2 * eps);
}

export function getSeededRandom(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
