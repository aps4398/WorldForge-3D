import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ASSET_LIBRARY_ITEMS } from '../data/demoWorld';
import { EntityCategory } from '../types/world';

interface AssetLibraryViewProps {
  activeWorldName: string;
  onSpawnAsset: (assetId: string) => void;
}

export function AssetLibraryView({
  activeWorldName,
  onSpawnAsset,
}: AssetLibraryViewProps) {
  const [filter, setFilter] = useState<'all' | EntityCategory>('all');
  const [addedToast, setAddedToast] = useState<string | null>(null);

  const visible =
    filter === 'all'
      ? ASSET_LIBRARY_ITEMS
      : ASSET_LIBRARY_ITEMS.filter((i) => i.category === filter);

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold text-white">
            Procedural Asset Library
          </h1>
          <p className="mt-2 text-sm text-[#98a3b6]">
            Composite multi-part 3D structures, interactive props, NPC archetypes, creatures, and vehicles generated natively in Three.js.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-[#10141b] p-1 border border-white/10">
          {(['all', 'structure', 'interactive', 'npc', 'vehicle'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`rounded px-3 py-1.5 text-xs font-medium capitalize cursor-pointer transition-colors ${
                filter === tab
                  ? 'bg-[#e59a38] text-[#0b0e14]'
                  : 'text-[#a2aec1] hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {addedToast && (
        <div className="mt-4 rounded-md border border-[#e59a38]/40 bg-[#151a23] px-4 py-2 text-xs text-[#f5e7cf]">
          {addedToast}
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((asset) => (
          <div
            key={asset.id}
            className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#10141b] p-5"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-white">
                  {asset.name}
                </h2>
                <span className="text-[11px] capitalize text-[#8d98ab]">
                  {asset.category}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#9ea9bc]">
                {asset.summary}
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3">
              <span className="font-mono text-[11px] text-[#7f8a9d] tabular-nums">
                Radius {asset.collisionRadius}m
              </span>
              <button
                onClick={() => {
                  onSpawnAsset(asset.id);
                  setAddedToast(`Added "${asset.name}" to ${activeWorldName}. Open Editor or Play to inspect it.`);
                  window.setTimeout(() => setAddedToast(null), 3200);
                }}
                className="inline-flex items-center gap-1 rounded bg-white/8 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#e59a38] hover:text-[#0b0e14] cursor-pointer transition-colors"
              >
                <Plus size={13} />
                Add to World
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
