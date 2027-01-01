import {
  ArrowRight,
  Compass,
  Layers,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useState } from 'react';
import {
  EXAMPLE_PROMPTS,
  FEATURED_TEMPLATES,
  LOST_KINGDOM_BLUEPRINT,
} from '../data/demoWorld';
import { WorldCanvas } from '../engine/r3f/WorldCanvas';
import {
  GraphicsSettings,
  SavedWorldProject,
  TerrainConfig,
  WeatherType,
  WorldBlueprint,
} from '../types/world';

interface HomeViewProps {
  projects: SavedWorldProject[];
  graphics: GraphicsSettings;
  onStartGenerate: (prompt: string) => void;
  onOpenProject: (project: SavedWorldProject, mode: 'play' | 'editor') => void;
  onSelectTemplate: (blueprint: WorldBlueprint) => void;
}

function formatHour(h: number): string {
  const hrs = Math.floor(((h % 24) + 24) % 24);
  const mins = Math.floor((h % 1) * 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function HomeView({
  projects,
  graphics,
  onStartGenerate,
  onOpenProject,
  onSelectTemplate,
}: HomeViewProps) {
  const [prompt, setPrompt] = useState(EXAMPLE_PROMPTS[0]);

  // Interactive R3F Hero Terrain & Dynamic Sky controls
  const [heroTerrain, setHeroTerrain] = useState<TerrainConfig>(
    () => structuredClone(LOST_KINGDOM_BLUEPRINT.terrain)
  );
  const [timeOfDay, setTimeOfDay] = useState(9.6);
  const [autoCycle, setAutoCycle] = useState(true);
  const [weather, setWeather] = useState<WeatherType>('clear');
  const [showEnvBar, setShowEnvBar] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    onStartGenerate(prompt.trim());
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#090b0f] text-[#eef1f6]">
      {/* Hero Section with live interactive React Three Fiber + Drei 3D Terrain & Sky */}
      <section className="relative h-[580px] w-full overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 h-full w-full">
          <WorldCanvas
            terrain={heroTerrain}
            style="fantasy"
            timeOfDay={timeOfDay}
            autoCycle={autoCycle}
            cycleSpeed={3.2}
            weather={weather}
            vegetationScale={Math.min(graphics.vegetationScale, 0.8)}
            segments={graphics.quality === 'high' ? 104 : 84}
            autoRotate
            enableZoom={false}
            onTimeTick={(h) => setTimeOfDay(h)}
          />
        </div>

        {/* Measured readability scrims — pointer-events-none so user can orbit terrain directly */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090b0f] via-[#090b0f]/42 to-[#090b0f]/18" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090b0f]/88 via-[#090b0f]/38 to-transparent" />

        {/* Subtle Environment Controls Toggle (top-right inside hero) */}
        <div className="absolute right-6 top-5 z-20 flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={() => setShowEnvBar((v) => !v)}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#0d1118]/90 px-3 py-1.5 text-xs font-medium text-[#e4e9f2] hover:border-[#e59a38] cursor-pointer transition-colors"
          >
            <SlidersHorizontal size={13} />
            <span className="font-mono tabular-nums">{formatHour(timeOfDay)}</span>
            <span aria-hidden="true" className="text-white/30">·</span>
            <span>Sky &amp; Terrain</span>
          </button>

          {showEnvBar && (
            <div className="w-64 rounded-lg border border-white/15 bg-[#0d1118]/95 p-4 space-y-3 text-xs shadow-xl">
              <div>
                <div className="flex items-center justify-between text-[#c2cbd9]">
                  <span className="inline-flex items-center gap-1.5">
                    <Sun size={12} className="text-[#f5b351]" />
                    Day / Night Cycle
                  </span>
                  <span className="font-mono tabular-nums">{formatHour(timeOfDay)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.15}
                  value={timeOfDay}
                  onChange={(e) => {
                    setAutoCycle(false);
                    setTimeOfDay(Number(e.target.value));
                  }}
                  className="mt-1.5 w-full accent-[#e59a38]"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setAutoCycle((v) => !v)}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-white/15 py-1.5 text-[11px] text-[#e2e7f0] hover:bg-white/5 cursor-pointer"
                >
                  {autoCycle ? <Pause size={11} /> : <Play size={11} />}
                  {autoCycle ? 'Pause Cycle' : 'Play Cycle'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setHeroTerrain((prev) => ({
                      ...prev,
                      hasRiver: !prev.hasRiver,
                    }))
                  }
                  className={`flex-1 rounded border py-1.5 text-[11px] cursor-pointer ${
                    heroTerrain.hasRiver
                      ? 'border-[#e59a38]/60 bg-[#e59a38]/15 text-[#f5b351]'
                      : 'border-white/15 text-[#b6c0d1]'
                  }`}
                >
                  River {heroTerrain.hasRiver ? 'On' : 'Off'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={weather}
                  onChange={(e) => setWeather(e.target.value as WeatherType)}
                  className="flex-1 rounded border border-white/15 bg-[#151b25] px-2 py-1.5 text-[11px] text-white"
                >
                  <option value="clear">Clear Sky</option>
                  <option value="rain">Rain</option>
                  <option value="snow">Snow</option>
                  <option value="fog">Morning Fog</option>
                  <option value="storm">Storm</option>
                  <option value="embers">Embers</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setHeroTerrain((prev) => ({
                      ...prev,
                      seed: Math.floor(Math.random() * 90000) + 1000,
                    }))
                  }
                  className="inline-flex items-center justify-center rounded border border-white/15 p-1.5 text-[#d4dce8] hover:bg-white/10 cursor-pointer"
                  title="Regenerate mountain & valley seed"
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Hero Copy & Prompt Box */}
        <div className="pointer-events-none relative z-10 mx-auto flex h-full max-w-[1440px] flex-col justify-end px-6 pb-12">
          <p className="mb-3 text-xs font-medium tracking-[0.14em] text-[#f5b351]">
            Imagine It · Generate It · Play It
          </p>
          <h1 className="max-w-3xl font-display text-[clamp(2.4rem,4.4vw,4rem)] font-semibold leading-[1.06] tracking-tight text-white [text-wrap:balance]">
            Turn a single sentence into a playable 3D world
          </h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#cfd6e3]">
            Describe kingdoms, neon cities, frontier colonies, or haunted islands. WorldForge AI builds real procedural mountains, valleys, rivers, dynamic skies, NPCs, physics, and quests you can explore immediately.
          </p>

          <form
            onSubmit={handleSubmit}
            className="pointer-events-auto mt-7 flex w-full max-w-3xl flex-col gap-3 sm:flex-row"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe your world, biomes, creatures, quests, and vehicles..."
              className="flex-1 rounded-md border border-white/15 bg-[#10141b]/95 px-4 py-3 text-sm text-white placeholder-[#7d889b] focus:border-[#e59a38] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-md bg-[#e59a38] px-6 py-3 text-sm font-semibold text-[#0b0e14] whitespace-nowrap shrink-0 cursor-pointer hover:bg-[#f5b351] transition-colors"
            >
              Generate World
              <ArrowRight size={16} />
            </button>
          </form>

          <div className="pointer-events-auto mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#a5b0c2]">
            <span>Try:</span>
            {['Cyberpunk City', 'Mars Outpost', 'Nordic Village'].map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setPrompt(EXAMPLE_PROMPTS[idx + 1] || EXAMPLE_PROMPTS[0])}
                className="underline decoration-white/25 underline-offset-4 hover:text-[#f5b351] hover:decoration-[#f5b351] cursor-pointer transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] space-y-16 px-6 py-14">
        {/* Featured World Templates */}
        <section>
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-white">
                Featured World Templates
              </h2>
              <p className="mt-1 text-sm text-[#8e99ab]">
                Launch a handcrafted, fully playable 3D realm or customize it with AI commands.
              </p>
            </div>
            <button
              onClick={() => onSelectTemplate(structuredClone(LOST_KINGDOM_BLUEPRINT))}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#f5b351] hover:text-white cursor-pointer transition-colors"
            >
              Enter The Lost Kingdom
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
            {FEATURED_TEMPLATES.map((tpl) => (
              <article
                key={tpl.id}
                className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#10141b] p-5 transition-colors hover:border-white/20"
              >
                <div>
                  <div className="mb-3 h-[2px] w-10" style={{ backgroundColor: tpl.accent }} />
                  <h3 className="font-display text-lg font-semibold text-white">
                    {tpl.name}
                  </h3>
                  <div className="mt-1 flex items-center gap-2 text-xs text-[#8b96a8]">
                    <span>{tpl.genre}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{tpl.style}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{tpl.size}</span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#a8b2c3] line-clamp-3">
                    {tpl.prompt}
                  </p>
                </div>

                <div className="mt-6 flex items-center gap-3 pt-4 border-t border-white/5">
                  <button
                    onClick={() => onSelectTemplate(tpl.blueprintFactory())}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-white/8 px-3 py-2 text-xs font-medium text-white hover:bg-[#e59a38] hover:text-[#0b0e14] cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Play size={13} />
                    Play Now
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Recent Saved Worlds */}
        <section>
          <div className="border-b border-white/10 pb-4">
            <h2 className="font-display text-2xl font-semibold text-white">
              Your Recent Worlds
            </h2>
            <p className="mt-1 text-sm text-[#8e99ab]">
              Automatically saved locally in your browser with full version history.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {projects.slice(0, 6).map((proj) => (
              <div
                key={proj.id}
                className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#10141b] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-lg font-semibold text-white truncate">
                      {proj.blueprint.name}
                    </h3>
                    <span className="font-mono text-[11px] text-[#7e899c] tabular-nums shrink-0">
                      v{proj.blueprint.version}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8b96a8]">
                    <span className="capitalize">{proj.blueprint.style}</span>
                    <span aria-hidden="true">·</span>
                    <span>{proj.blueprint.entities.length} objects</span>
                    <span aria-hidden="true">·</span>
                    <span>{proj.blueprint.quests.length} quests</span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#a3aebf] line-clamp-2">
                    {proj.blueprint.tagline || proj.blueprint.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center gap-3 pt-4 border-t border-white/5">
                  <button
                    onClick={() => onOpenProject(proj, 'play')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#e59a38] px-3 py-2 text-xs font-semibold text-[#0b0e14] hover:bg-[#f5b351] cursor-pointer transition-colors"
                  >
                    <Compass size={13} />
                    Enter World
                  </button>
                  <button
                    onClick={() => onOpenProject(proj, 'editor')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-[#d4dbe6] hover:bg-white/5 cursor-pointer transition-colors"
                  >
                    <Layers size={13} />
                    Edit
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Architecture Overview */}
        <section className="grid grid-cols-1 gap-8 border-t border-white/10 pt-12 md:grid-cols-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              01. Procedural Terrain &amp; Dynamic Sky
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#8f9aad]">
              Powered by React Three Fiber and Drei with layered heightfield mountains, carved rivers, instanced forests, atmospheric sky scattering, stars, and continuous day/night lighting.
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              02. Five-Agent World Pipeline
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#8f9aad]">
              World Architect, Environment Generator, Gameplay Designer, Character Intelligence, and World Verification collaborate to assemble coherent, verified 3D blueprints.
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              03. Playable Physics &amp; Live Editing
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#8f9aad]">
              Third- and first-person exploration, jumping, collision push-out, drivable vehicles, combat, AI NPC dialogue, terrain sculpting, and non-destructive world updates.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
