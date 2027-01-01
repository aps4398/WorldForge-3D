import { Environment, Lightformer, Sky, Stars } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { WeatherType, WorldStyle } from '../../types/world';

interface DynamicSkyProps {
  timeOfDay: number; // 0..24
  autoCycle?: boolean;
  cycleSpeed?: number; // hours per minute
  weather?: WeatherType;
  style?: WorldStyle;
  fogDensity?: number;
  sunIntensity?: number;
  castShadows?: boolean;
  onTimeTick?: (nextHour: number) => void;
}

const _skyColor = new THREE.Color();
const _nightColor = new THREE.Color('#09101f');
const _duskColor = new THREE.Color('#c77548');
const _dayColor = new THREE.Color('#7aa3cc');
const _rainColor = new THREE.Color('#4a5c6d');
const _cyberColor = new THREE.Color('#0d1626');
const _sunColor = new THREE.Color('#fff0cf');
const _dawnSun = new THREE.Color('#f29e68');
const _moonTint = new THREE.Color('#9ab6e0');

export function DynamicSky({
  timeOfDay,
  autoCycle = false,
  cycleSpeed = 1.2,
  weather = 'clear',
  style = 'fantasy',
  fogDensity = 0.0052,
  sunIntensity = 2.4,
  castShadows = true,
  onTimeTick,
}: DynamicSkyProps) {
  const { scene } = useThree();
  const hourRef = useRef(timeOfDay);
  const tickAccumRef = useRef(0);

  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const starsGroupRef = useRef<THREE.Group | null>(null);
  const moonRef = useRef<THREE.Mesh | null>(null);
  const fogRef = useRef<THREE.FogExp2 | null>(null);

  useEffect(() => {
    hourRef.current = timeOfDay;
  }, [timeOfDay]);

  const weatherPointsGeo = useMemo(() => {
    if (weather === 'clear' || weather === 'fog') return null;
    const count = weather === 'storm' ? 800 : weather === 'rain' ? 600 : 380;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 140;
      pos[i * 3 + 1] = Math.random() * 52;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [weather]);

  useEffect(() => {
    return () => {
      weatherPointsGeo?.dispose();
    };
  }, [weatherPointsGeo]);

  const weatherRef = useRef<THREE.Points | null>(null);

  // Initial sun coordinates for Drei <Sky>
  const sunAngle = (((timeOfDay % 24) + 24) % 24 - 6) / 12 * Math.PI;
  const sinA = Math.sin(sunAngle);
  const cosA = Math.cos(sunAngle);
  const daylight = THREE.MathUtils.clamp((sinA + 0.16) / 0.84, 0, 1);
  const isNight = daylight < 0.18;
  const showDreiSky = daylight > 0.08 && style !== 'cyberpunk';

  const sunPosition: [number, number, number] = [
    cosA * 120,
    Math.max(-18, sinA * 100),
    -65,
  ];

  useFrame((_state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (autoCycle) {
      hourRef.current = (hourRef.current + (dt * cycleSpeed) / 60) % 24;
      tickAccumRef.current += dt;
      if (tickAccumRef.current >= 0.2 && onTimeTick) {
        tickAccumRef.current = 0;
        onTimeTick(hourRef.current);
      }
    }

    const h = ((hourRef.current % 24) + 24) % 24;
    const angle = ((h - 6) / 12) * Math.PI;
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const dl = THREE.MathUtils.clamp((s + 0.16) / 0.84, 0, 1);
    const dusk = Math.max(0, 1 - Math.abs(s) * 3.0) * (style === 'cyberpunk' ? 0.15 : 0.72);

    const baseDay = weather === 'rain' || weather === 'storm' ? _rainColor : _dayColor;
    _skyColor.copy(_nightColor).lerp(baseDay, dl).lerp(_duskColor, dusk);
    if (style === 'cyberpunk') {
      _skyColor.lerp(_cyberColor, 0.65);
    }

    scene.background = _skyColor;
    if (fogRef.current) {
      fogRef.current.color.copy(_skyColor);
      fogRef.current.density =
        weather === 'fog'
          ? Math.max(fogDensity, 0.011)
          : weather === 'storm'
            ? Math.max(fogDensity, 0.0085)
            : fogDensity;
    }

    if (dirLightRef.current) {
      dirLightRef.current.position.set(c * 80, Math.max(18, Math.abs(s) * 85), -45);
      dirLightRef.current.intensity = THREE.MathUtils.lerp(0.32, sunIntensity, dl);
      dirLightRef.current.color
        .copy(dl > 0.35 ? _sunColor : dl > 0.12 ? _dawnSun : _moonTint);
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.intensity = THREE.MathUtils.lerp(0.28, 0.92, dl);
    }

    if (moonRef.current) {
      moonRef.current.position.set(-c * 145, -s * 120, 80);
      moonRef.current.visible = s < 0.22;
    }

    if (starsGroupRef.current) {
      starsGroupRef.current.visible = dl < 0.42 || style === 'cyberpunk';
    }

    if (weatherRef.current && weatherPointsGeo) {
      const attr = weatherPointsGeo.attributes.position as THREE.BufferAttribute;
      const fall = weather === 'snow' ? 4.8 : weather === 'embers' ? -3.4 : 24;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) - fall * dt;
        if (y < 0) y = 50;
        if (y > 52) y = 2;
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
    }
  });

  return (
    <>
      <fogExp2 ref={fogRef} attach="fog" args={['#7aa3cc', fogDensity]} />

      {/* Zero-404 procedural studio reflections for water, crystals, and metals */}
      <Environment resolution={128} frames={1}>
        <Lightformer
          form="ring"
          intensity={1.5}
          color="#fff4e0"
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={20}
        />
        <Lightformer
          form="rect"
          intensity={0.9}
          color="#8fbce8"
          position={[-14, 6, -8]}
          scale={[16, 8, 1]}
          target={[0, 0, 0]}
        />
      </Environment>

      {/* Drei atmospheric Sky dome */}
      {showDreiSky && (
        <Sky
          distance={450}
          sunPosition={sunPosition}
          turbidity={weather === 'rain' || weather === 'storm' ? 12 : daylight < 0.45 ? 8 : 3.5}
          rayleigh={daylight < 0.45 ? 2.8 : 1.15}
          mieCoefficient={0.005}
          mieDirectionalG={0.8}
        />
      )}

      {/* Moon orb */}
      <mesh ref={moonRef} visible={isNight}>
        <sphereGeometry args={[5.5, 16, 16]} />
        <meshBasicMaterial color="#dbe6f7" fog={false} />
      </mesh>

      {/* Drei Starfield */}
      <group ref={starsGroupRef} visible={isNight || style === 'cyberpunk'}>
        <Stars
          radius={210}
          depth={45}
          count={1600}
          factor={3.6}
          saturation={0.2}
          fade
          speed={0.4}
        />
      </group>

      {/* 3-Point Outdoor Lighting Rig */}
      <hemisphereLight
        ref={hemiLightRef}
        args={['#a9cde8', '#4f4634', 0.88]}
      />
      <directionalLight
        ref={dirLightRef}
        position={[55, 72, -38]}
        intensity={sunIntensity}
        color="#fff0cf"
        castShadow={castShadows}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-85}
        shadow-camera-right={85}
        shadow-camera-top={85}
        shadow-camera-bottom={-85}
        shadow-camera-near={10}
        shadow-camera-far={240}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
      />
      <directionalLight
        position={[-45, 28, 52]}
        intensity={0.42}
        color="#8cb7e6"
      />

      {/* Dynamic Weather Particles */}
      {weatherPointsGeo && (
        <points ref={weatherRef} geometry={weatherPointsGeo}>
          <pointsMaterial
            color={
              weather === 'embers'
                ? '#ff9d42'
                : weather === 'snow'
                  ? '#eef4ff'
                  : '#9dc2df'
            }
            size={weather === 'snow' ? 0.38 : weather === 'embers' ? 0.34 : 0.25}
            transparent
            opacity={weather === 'embers' ? 0.88 : 0.65}
          />
        </points>
      )}
    </>
  );
}
