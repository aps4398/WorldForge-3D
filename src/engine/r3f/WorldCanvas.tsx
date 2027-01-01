import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import {
  TerrainConfig,
  WeatherType,
  WorldStyle,
} from '../../types/world';
import { DynamicSky } from './DynamicSky';
import { ProceduralTerrain } from './ProceduralTerrain';

interface WorldCanvasProps {
  terrain: TerrainConfig;
  style?: WorldStyle;
  timeOfDay: number;
  autoCycle?: boolean;
  cycleSpeed?: number;
  weather?: WeatherType;
  fogDensity?: number;
  sunIntensity?: number;
  vegetationScale?: number;
  segments?: number;
  autoRotate?: boolean;
  enableZoom?: boolean;
  cameraPosition?: [number, number, number];
  controlsTarget?: [number, number, number];
  onTimeTick?: (nextHour: number) => void;
  className?: string;
}

function detectSoftwareGl(): boolean {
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
}

export function WorldCanvas({
  terrain,
  style = 'fantasy',
  timeOfDay,
  autoCycle = true,
  cycleSpeed = 1.2,
  weather = 'clear',
  fogDensity = 0.0052,
  sunIntensity = 2.4,
  vegetationScale = 0.8,
  segments = 88,
  autoRotate = true,
  enableZoom = false,
  cameraPosition = [42, 32, 66],
  controlsTarget = [-6, 8, -14],
  onTimeTick,
  className = 'h-full w-full',
}: WorldCanvasProps) {
  const isSoftwareGl = useMemo(() => detectSoftwareGl(), []);

  return (
    <div className={className}>
      <Canvas
        shadows={!isSoftwareGl}
        dpr={isSoftwareGl ? 1 : [1, 2]}
        camera={{ position: cameraPosition, fov: 50, near: 0.5, far: 720 }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
        }}
      >
        <DynamicSky
          timeOfDay={timeOfDay}
          autoCycle={autoCycle}
          cycleSpeed={cycleSpeed}
          weather={weather}
          style={style}
          fogDensity={fogDensity}
          sunIntensity={sunIntensity}
          castShadows={!isSoftwareGl}
          onTimeTick={onTimeTick}
        />

        <ProceduralTerrain
          terrain={terrain}
          style={style}
          segments={isSoftwareGl ? Math.min(segments, 68) : segments}
          vegetationScale={vegetationScale}
          castShadows={!isSoftwareGl}
        />

        <OrbitControls
          target={controlsTarget}
          enableDamping={!isSoftwareGl}
          dampingFactor={0.05}
          enablePan={false}
          enableZoom={enableZoom}
          autoRotate={autoRotate && !isSoftwareGl}
          autoRotateSpeed={0.35}
          minPolarAngle={0.28}
          maxPolarAngle={Math.PI * 0.45}
          minDistance={28}
          maxDistance={150}
        />
      </Canvas>
    </div>
  );
}
