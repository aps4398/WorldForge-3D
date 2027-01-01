import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EXAMPLE_PROMPTS,
  WORLD_SIZE_OPTIONS,
  WORLD_STYLE_OPTIONS,
} from '../data/demoWorld';
import { WorldCanvas } from '../engine/r3f/WorldCanvas';
import {
  AgentStepReport,
  BiomeType,
  TerrainConfig,
  VerificationReport,
  WeatherType,
  WorldBlueprint,
  WorldSize,
  WorldStyle,
} from '../types/world';

interface CreateWorldViewProps {
  initialPrompt?: string;
  onWorldGenerated: (blueprint: WorldBlueprint) => void;
}

const DEFAULT_AGENTS: AgentStepReport[] = [
  { agent: 'World Architect', status: 'pending', summary: 'Designs terrain, biomes, atmosphere, and scale.' },
  { agent: 'Environment Generator', status: 'pending', summary: 'Places structures, roads, ruins, and interactive props.' },
  { agent: 'Gameplay Designer', status: 'pending', summary: 'Generates achievable main, side, and exploration quests.' },
  { agent: 'Character Intelligence', status: 'pending', summary: 'Creates NPC personalities, merchants, enemies, and bosses.' },
  { agent: 'World Verification', status: 'pending', summary: 'Validates spawns, bounds, quest links, and auto-repairs issues.' },
];

const STYLE_TERRAIN_PRESETS: Record<
  WorldStyle,
  { biome: BiomeType; grass: string; rock: string; sand: string; snow: string; water: string; trees: number; maxH: number; river: boolean; weather: WeatherType; time: number }
> = {
  fantasy: { biome: 'temperate', grass: '#4c7442', rock: '#696c72', sand: '#c9b386', snow: '#e8eef5', water: '#28728f', trees: 0.72, maxH: 24, river: true, weather: 'clear', time: 9.8 },
  medieval: { biome: 'forest', grass: '#486939', rock: '#5f6369', sand: '#b8a57d', snow: '#dfe6ee', water: '#26637a', trees: 0.8, maxH: 20, river: true, weather: 'fog', time: 16.5 },
  realistic: { biome: 'alpine', grass: '#4d6b43', rock: '#676b70', sand: '#c2b08a', snow: '#edf2f7', water: '#236682', trees: 0.65, maxH: 28, river: true, weather: 'clear', time: 11.2 },
  'low-poly': { biome: 'temperate', grass: '#59a653', rock: '#828b99', sand: '#e0c684', snow: '#f2f6fa', water: '#2d93b5', trees: 0.68, maxH: 22, river: true, weather: 'clear', time: 13.0 },
  cinematic: { biome: 'coastal', grass: '#49633e', rock: '#5c5f66', sand: '#c9ad7f', snow: '#e8e2d8', water: '#225e78', trees: 0.62, maxH: 26, river: true, weather: 'clear', time: 17.6 },
  'sci-fi': { biome: 'desert', grass: '#a65a3c', rock: '#7a3f2d', sand: '#c47451', snow: '#d99f82', water: '#385d6b', trees: 0.08, maxH: 20, river: false, weather: 'embers', time: 16.2 },
  cyberpunk: { biome: 'cyber', grass: '#1f2633', rock: '#2d3544', sand: '#28303d', snow: '#4d5b73', water: '#16384d', trees: 0.1, maxH: 10, river: true, weather: 'rain', time: 22.8 },
  'post-apocalyptic': { biome: 'wasteland', grass: '#786b52', rock: '#59534b', sand: '#9c8663', snow: '#b5a992', water: '#4c574b', trees: 0.16, maxH: 16, river: false, weather: 'fog', time: 17.2 },
  cartoon: { biome: 'temperate', grass: '#61b849', rock: '#7f899c', sand: '#f0d284', snow: '#f7faff', water: '#33a3cc', trees: 0.72, maxH: 20, river: true, weather: 'clear', time: 12.4 },
  'pixel-3d': { biome: 'temperate', grass: '#539945', rock: '#6e737a', sand: '#d1bb7f', snow: '#eef3f7', water: '#2f7fa3', trees: 0.6, maxH: 18, river: true, weather: 'clear', time: 10.6 },
};

export function CreateWorldView({
  initialPrompt = '',
  onWorldGenerated,
}: CreateWorldViewProps) {
  const [prompt, setPrompt] = useState(initialPrompt || EXAMPLE_PROMPTS[0]);
  const [style, setStyle] = useState<WorldStyle>('fantasy');
  const [genre, setGenre] = useState('Open-World Adventure');
  const [worldSize, setWorldSize] = useState<WorldSize>('medium');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Live preview controls synced with style selector
  const preset = STYLE_TERRAIN_PRESETS[style];
  const [previewSeed, setPreviewSeed] = useState(1337);
  const [previewTime, setPreviewTime] = useState(preset.time);
  const [previewWeather, setPreviewWeather] = useState<WeatherType>(preset.weather);
  const [previewRiver, setPreviewRiver] = useState(preset.river);

  const [gameplay, setGameplay] = useState({
    healthEnabled: true,
    staminaEnabled: true,
    inventoryEnabled: true,
    craftingEnabled: true,
    combatEnabled: true,
    xpEnabled: true,
  });

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentStepReport[]>(DEFAULT_AGENTS);
  const [result, setResult] = useState<{
    blueprint: WorldBlueprint;
    verification: VerificationReport;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialPrompt) setPrompt(initialPrompt);
  }, [initialPrompt]);

  const handleStylePick = (nextStyle: WorldStyle) => {
    setStyle(nextStyle);
    const p = STYLE_TERRAIN_PRESETS[nextStyle];
    setPreviewTime(p.time);
    setPreviewWeather(p.weather);
    setPreviewRiver(p.river);
  };

  const sizeUnits = WORLD_SIZE_OPTIONS.find((s) => s.id === worldSize)?.units || 160;

  const previewTerrain = useMemo<TerrainConfig>(
    () => ({
      seed: previewSeed,
      size: sizeUnits,
      maxHeight: preset.maxH,
      roughness: 0.88,
      waterLevel: 1.8,
      hasIslandFalloff: style !== 'cyberpunk' && style !== 'sci-fi' && style !== 'post-apocalyptic',
      hasRiver: previewRiver,
      riverOffset: -4,
      primaryBiome: preset.biome,
      treeDensity: preset.trees,
      rockDensity: 0.5,
      grassColor: preset.grass,
      rockColor: preset.rock,
      sandColor: preset.sand,
      snowColor: preset.snow,
      waterColor: preset.water,
    }),
    [previewSeed, sizeUnits, preset, style, previewRiver]
  );

  const handleGenerate = async () => {
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setError(null);
    setResult(null);
    setAgents(
      DEFAULT_AGENTS.map((a, idx) => ({
        ...a,
        status: idx === 0 ? 'running' : 'pending',
      }))
    );

    const controller = new AbortController();
    abortRef.current = controller;

    let stepIdx = 0;
    const interval = window.setInterval(() => {
      stepIdx = Math.min(3, stepIdx + 1);
      setAgents((prev) =>
        prev.map((a, i) => ({
          ...a,
          status: i < stepIdx ? 'done' : i === stepIdx ? 'running' : 'pending',
        }))
      );
    }, 1800);

    try {
      const resp = await fetch('/api/generate-world', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: prompt.trim(),
          style,
          genre,
          worldSize,
          gameplay,
        }),
      });
      const data = await resp.json();
      clearInterval(interval);

      if (!resp.ok) {
        throw new Error(data.error || 'World generation failed.');
      }

      setAgents(data.agents || DEFAULT_AGENTS.map((a) => ({ ...a, status: 'done' })));
      setResult({
        blueprint: data.blueprint,
        verification: data.verification,
      });
    } catch (err) {
      clearInterval(interval);
      if ((err as Error).name === 'AbortError') {
        setError('Generation cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to generate world.');
      }
      setAgents((prev) =>
        prev.map((a) => (a.status === 'running' ? { ...a, status: 'error' } : a))
      );
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="mx-auto max-w-[1320px] px-6 py-10">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-3xl font-semibold text-white">
          Create a New 3D World
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#9aa5b8]">
          Describe the environment, mood, structures, creatures, and gameplay goals. Preview the live terrain biome and sky on the right, then generate the full playable blueprint.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Left: World Creation Form */}
        <div className="space-y-8 lg:col-span-6">
          <div>
            <label className="block text-sm font-medium text-[#e4e9f2]">
              World Description
            </label>
            <textarea
              rows={5}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Example: Create a volcanic archipelago with obsidian temples, rope bridges, glowing lava caves, crystal golems, and a sky glider."
              className="mt-2 w-full rounded-lg border border-white/15 bg-[#10141b] p-4 text-sm leading-relaxed text-white placeholder-[#6f7b8f] focus:border-[#e59a38] focus:outline-none"
            />
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[#8f9aad]">
              <span>Quick prompts:</span>
              {['Medieval Kingdom', 'Cyberpunk City', 'Alpine Village', 'Mars Colony'].map(
                (label, idx) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setPrompt(EXAMPLE_PROMPTS[idx])}
                    className="underline decoration-white/20 underline-offset-4 hover:text-[#f5b351] cursor-pointer"
                  >
                    {label}
                  </button>
                )
              )}
            </div>
          </div>

          {/* Visual Style Selector */}
          <div>
            <label className="block text-sm font-medium text-[#e4e9f2]">
              Visual Style
            </label>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {WORLD_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleStylePick(opt.id)}
                  className={`rounded-md border px-2.5 py-2 text-left text-xs font-medium cursor-pointer transition-colors ${
                    style === opt.id
                      ? 'border-[#e59a38] bg-[#e59a38]/15 text-[#f5b351]'
                      : 'border-white/10 bg-[#10141b] text-[#b5bfd0] hover:border-white/25 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Size & Genre Selectors */}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-[#e4e9f2]">
                World Size
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {WORLD_SIZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWorldSize(opt.id)}
                    className={`rounded-md border px-3 py-2 text-left cursor-pointer transition-colors ${
                      worldSize === opt.id
                        ? 'border-[#e59a38] bg-[#e59a38]/15 text-[#f5b351]'
                        : 'border-white/10 bg-[#10141b] text-[#b5bfd0] hover:border-white/25'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="font-mono text-[11px] opacity-75 tabular-nums">
                      {opt.units}×{opt.units}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#e4e9f2]">
                Genre
              </label>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="mt-2 w-full rounded-md border border-white/15 bg-[#10141b] px-3 py-2.5 text-sm text-white focus:border-[#e59a38] focus:outline-none"
              >
                <option>Open-World Adventure</option>
                <option>Fantasy RPG</option>
                <option>Survival Exploration</option>
                <option>Action Combat</option>
                <option>Sci-Fi Frontier</option>
                <option>Peaceful Sandbox</option>
                <option>Mystery Investigation</option>
              </select>
            </div>
          </div>

          {/* Advanced Gameplay Toggles */}
          <div className="border-t border-white/10 pt-5">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs font-medium text-[#9ea9bc] hover:text-white cursor-pointer"
            >
              {showAdvanced ? 'Hide gameplay system toggles' : 'Configure gameplay systems'}
            </button>

            {showAdvanced && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  ['healthEnabled', 'Health'],
                  ['staminaEnabled', 'Stamina'],
                  ['inventoryEnabled', 'Inventory'],
                  ['craftingEnabled', 'Crafting'],
                  ['combatEnabled', 'Combat'],
                  ['xpEnabled', 'XP & Levels'],
                ].map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2.5 rounded-md border border-white/10 bg-[#10141b] px-3 py-2 text-xs text-[#d6dde8] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={gameplay[key as keyof typeof gameplay]}
                      onChange={(e) =>
                        setGameplay((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="accent-[#e59a38]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={generating || !prompt.trim()}
              onClick={handleGenerate}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-[#e59a38] px-6 py-3 text-sm font-semibold text-[#0b0e14] disabled:opacity-50 hover:bg-[#f5b351] cursor-pointer transition-colors"
            >
              {generating ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Forging World...
                </>
              ) : (
                'Generate World'
              )}
            </button>

            {generating && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 px-4 py-3 text-xs font-medium text-[#d4dce8] hover:bg-white/5 cursor-pointer"
              >
                <X size={14} />
                Cancel
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-start justify-between gap-3 rounded-lg border border-red-500/35 bg-red-950/35 p-4 text-sm text-red-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={handleGenerate}
                className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-white bg-white/10 hover:bg-white/20 cursor-pointer shrink-0"
              >
                <RotateCcw size={12} />
                Retry
              </button>
            </div>
          )}
        </div>

        {/* Right: Live R3F Biome Preview + 5-Agent Pipeline */}
        <aside className="space-y-6 lg:col-span-6">
          <div className="overflow-hidden rounded-lg border border-white/10 bg-[#10141b]">
            <div className="h-72 w-full">
              <WorldCanvas
                terrain={previewTerrain}
                style={style}
                timeOfDay={previewTime}
                autoCycle={false}
                weather={previewWeather}
                segments={72}
                vegetationScale={0.7}
                autoRotate
                enableZoom
                cameraPosition={[38, 28, 56]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3 text-xs">
              <div className="flex items-center gap-3">
                <label className="text-[#98a3b6]">Time</label>
                <input
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.2}
                  value={previewTime}
                  onChange={(e) => setPreviewTime(Number(e.target.value))}
                  className="w-24 accent-[#e59a38]"
                />
                <span className="font-mono text-[11px] text-[#dce3ef] tabular-nums">
                  {previewTime.toFixed(1)}h
                </span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={previewWeather}
                  onChange={(e) => setPreviewWeather(e.target.value as WeatherType)}
                  className="rounded border border-white/15 bg-[#151b25] px-2 py-1 text-[11px] text-white"
                >
                  <option value="clear">Clear</option>
                  <option value="rain">Rain</option>
                  <option value="snow">Snow</option>
                  <option value="fog">Fog</option>
                  <option value="storm">Storm</option>
                  <option value="embers">Embers</option>
                </select>
                <button
                  type="button"
                  onClick={() => setPreviewRiver((v) => !v)}
                  className={`rounded border px-2 py-1 text-[11px] cursor-pointer ${
                    previewRiver
                      ? 'border-[#e59a38]/60 bg-[#e59a38]/15 text-[#f5b351]'
                      : 'border-white/15 text-[#a9b4c7]'
                  }`}
                >
                  River
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSeed(Math.floor(Math.random() * 90000) + 1000)}
                  className="rounded border border-white/15 p-1 text-[#d4dce8] hover:bg-white/10 cursor-pointer"
                  title="New terrain seed"
                >
                  <RefreshCw size={12} />
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-[#10141b] p-6">
            <h2 className="font-display text-lg font-semibold text-white">
              Generation Pipeline
            </h2>
            <div className="mt-4 divide-y divide-white/8">
              {agents.map((a) => (
                <div key={a.agent} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="mt-0.5 shrink-0">
                    {a.status === 'running' ? (
                      <Loader2 size={15} className="animate-spin text-[#f5b351]" />
                    ) : a.status === 'done' || a.status === 'repaired' ? (
                      <CheckCircle2 size={15} className="text-emerald-400" />
                    ) : a.status === 'error' ? (
                      <AlertCircle size={15} className="text-red-400" />
                    ) : (
                      <div className="h-3.5 w-3.5 rounded-full border border-white/20" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">{a.agent}</span>
                      <span className="text-[11px] capitalize text-[#8994a7]">
                        {a.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#9ca7b9]">{a.summary}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {result && (
            <div className="rounded-lg border border-[#e59a38]/40 bg-[#151a23] p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-xl font-semibold text-white">
                    {result.blueprint.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#9ca7b9]">{result.blueprint.tagline}</p>
                </div>
                <span className="font-mono text-xs text-emerald-400 tabular-nums shrink-0">
                  {result.verification.score}/100
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 border-y border-white/10 py-3 text-center">
                <div>
                  <div className="font-mono text-base font-medium text-white tabular-nums">
                    {result.verification.stats.structures}
                  </div>
                  <div className="text-[11px] text-[#8d98aa]">Structures</div>
                </div>
                <div>
                  <div className="font-mono text-base font-medium text-white tabular-nums">
                    {result.verification.stats.npcs}
                  </div>
                  <div className="text-[11px] text-[#8d98aa]">NPCs</div>
                </div>
                <div>
                  <div className="font-mono text-base font-medium text-white tabular-nums">
                    {result.verification.stats.quests}
                  </div>
                  <div className="text-[11px] text-[#8d98aa]">Quests</div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onWorldGenerated(result.blueprint)}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#e59a38] px-4 py-3 text-sm font-semibold text-[#0b0e14] hover:bg-[#f5b351] cursor-pointer transition-colors"
              >
                <Play size={15} />
                Enter Generated World
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
