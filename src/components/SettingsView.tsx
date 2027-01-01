import { Server } from 'lucide-react';
import {
  AudioSettings,
  GraphicsSettings,
  MultiplayerSessionConfig,
} from '../types/world';

interface SettingsViewProps {
  audio: AudioSettings;
  graphics: GraphicsSettings;
  multiplayer: MultiplayerSessionConfig;
  onUpdateAudio: (next: AudioSettings) => void;
  onUpdateGraphics: (next: GraphicsSettings) => void;
  onUpdateMultiplayer: (next: MultiplayerSessionConfig) => void;
  onResetDemoData: () => void;
}

export function SettingsView({
  audio,
  graphics,
  multiplayer,
  onUpdateAudio,
  onUpdateGraphics,
  onUpdateMultiplayer,
  onResetDemoData,
}: SettingsViewProps) {
  return (
    <div className="mx-auto max-w-[960px] px-6 py-10 space-y-10">
      <div className="border-b border-white/10 pb-6">
        <h1 className="font-display text-3xl font-semibold text-white">Settings</h1>
        <p className="mt-2 text-sm text-[#98a3b6]">
          Tune rendering quality, procedural audio mixing, camera responsiveness, and multiplayer server configuration.
        </p>
      </div>

      {/* Audio */}
      <section className="rounded-lg border border-white/10 bg-[#10141b] p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-white">Audio Engine</h2>
          <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
            <input
              type="checkbox"
              checked={audio.muted}
              onChange={(e) => onUpdateAudio({ ...audio, muted: e.target.checked })}
              className="accent-[#e59a38]"
            />
            Mute All
          </label>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {([
            ['master', 'Master Volume'],
            ['ambience', 'Environmental Ambience'],
            ['sfx', 'Footsteps & Effects'],
            ['music', 'Adaptive Music Chords'],
          ] as const).map(([key, label]) => (
            <div key={key}>
              <div className="flex justify-between text-xs text-[#b5bfd0] tabular-nums">
                <span>{label}</span>
                <span>{Math.round(audio[key] * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audio[key]}
                onChange={(e) =>
                  onUpdateAudio({ ...audio, [key]: Number(e.target.value) })
                }
                className="mt-2 w-full accent-[#e59a38]"
              />
            </div>
          ))}
        </div>
      </section>

      {/* Graphics */}
      <section className="rounded-lg border border-white/10 bg-[#10141b] p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-white">
          Graphics & Controls
        </h2>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-[#9ca7ba]">Quality Preset</label>
            <select
              value={graphics.quality}
              onChange={(e) =>
                onUpdateGraphics({
                  ...graphics,
                  quality: e.target.value as GraphicsSettings['quality'],
                })
              }
              className="mt-1.5 w-full rounded border border-white/15 bg-[#151b25] px-3 py-2 text-sm text-white"
            >
              <option value="low">Low (Mobile / Battery Saver)</option>
              <option value="medium">Medium (Balanced)</option>
              <option value="high">High (Full Detail & 2K Shadows)</option>
            </select>
          </div>

          <div>
            <div className="flex justify-between text-xs text-[#b5bfd0] tabular-nums">
              <span>Vegetation Density</span>
              <span>{Math.round(graphics.vegetationScale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.3}
              max={1.2}
              step={0.1}
              value={graphics.vegetationScale}
              onChange={(e) =>
                onUpdateGraphics({
                  ...graphics,
                  vegetationScale: Number(e.target.value),
                })
              }
              className="mt-3 w-full accent-[#e59a38]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs text-[#b5bfd0] tabular-nums">
              <span>Camera Sensitivity</span>
              <span>{graphics.mouseSensitivity.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.2}
              step={0.1}
              value={graphics.mouseSensitivity}
              onChange={(e) =>
                onUpdateGraphics({
                  ...graphics,
                  mouseSensitivity: Number(e.target.value),
                })
              }
              className="mt-3 w-full accent-[#e59a38]"
            />
          </div>

          <div className="flex flex-col justify-center gap-3 text-xs text-[#d6dde8]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={graphics.shadows}
                onChange={(e) =>
                  onUpdateGraphics({ ...graphics, shadows: e.target.checked })
                }
                className="accent-[#e59a38]"
              />
              Enable Dynamic Shadows (Hardware GPU)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={graphics.invertY}
                onChange={(e) =>
                  onUpdateGraphics({ ...graphics, invertY: e.target.checked })
                }
                className="accent-[#e59a38]"
              />
              Invert Camera Vertical Look
            </label>
          </div>
        </div>
      </section>

      {/* Multiplayer Architecture Readiness */}
      <section className="rounded-lg border border-white/10 bg-[#10141b] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Server size={18} className="text-[#f5b351]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Multiplayer Server Architecture
              </h2>
              <p className="text-xs text-[#919db0]">
                Single-player runs fully offline in the browser. Shared multiplayer sessions require an external authoritative WebSocket server.
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] text-[#9aa5b8] shrink-0">
            Single-Player Active
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3 text-xs">
          <div>
            <label className="text-[#95a0b3]">Display Name</label>
            <input
              type="text"
              value={multiplayer.playerName}
              onChange={(e) =>
                onUpdateMultiplayer({ ...multiplayer, playerName: e.target.value })
              }
              className="mt-1 w-full rounded border border-white/15 bg-[#151b25] px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="text-[#95a0b3]">WebSocket Server URL</label>
            <input
              type="text"
              value={multiplayer.serverUrl}
              onChange={(e) =>
                onUpdateMultiplayer({ ...multiplayer, serverUrl: e.target.value })
              }
              placeholder="wss://your-server.example/worldforge"
              className="mt-1 w-full rounded border border-white/15 bg-[#151b25] px-3 py-2 text-white placeholder-[#5e6a7e]"
            />
          </div>
          <div>
            <label className="text-[#95a0b3]">Session Room Code</label>
            <input
              type="text"
              value={multiplayer.roomCode}
              onChange={(e) =>
                onUpdateMultiplayer({ ...multiplayer, roomCode: e.target.value })
              }
              placeholder="KINGDOM-01"
              className="mt-1 w-full rounded border border-white/15 bg-[#151b25] px-3 py-2 text-white placeholder-[#5e6a7e]"
            />
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-[#7f8a9d]">
          Synchronization contract ready for player transforms, shared interactive entity states, and cooperative quest progress once a WebSocket host is attached.
        </p>
      </section>

      {/* Data Management */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6">
        <div>
          <h3 className="text-sm font-medium text-white">Reset Demonstration World</h3>
          <p className="text-xs text-[#8c97a9]">
            Restore The Lost Kingdom to its original untouched blueprint.
          </p>
        </div>
        <button
          onClick={onResetDemoData}
          className="rounded-md border border-white/15 px-4 py-2 text-xs font-medium text-[#e2e7f0] hover:bg-white/5 cursor-pointer"
        >
          Reset Demo World
        </button>
      </section>
    </div>
  );
}
