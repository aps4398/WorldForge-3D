import { useEffect, useState } from 'react';
import { AssetLibraryView } from './components/AssetLibraryView';
import { CreateWorldView } from './components/CreateWorldView';
import { EditorView } from './components/EditorView';
import { HomeView } from './components/HomeView';
import { MyWorldsView } from './components/MyWorldsView';
import { Navbar } from './components/Navbar';
import { PlayViewport } from './components/PlayViewport';
import { SettingsView } from './components/SettingsView';
import {
  ASSET_LIBRARY_ITEMS,
  LOST_KINGDOM_BLUEPRINT,
} from './data/demoWorld';
import { soundEngine } from './engine/audio';
import {
  addVersionSnapshot,
  createProjectFromBlueprint,
  deleteProject,
  ensureDemoWorldSeeded,
  saveProject,
} from './engine/storage';
import {
  AppRoute,
  AudioSettings,
  GraphicsSettings,
  MultiplayerSessionConfig,
  SavedWorldProject,
  WorldBlueprint,
  WorldEntity,
} from './types/world';

const DEFAULT_AUDIO: AudioSettings = {
  master: 0.65,
  ambience: 0.4,
  sfx: 0.7,
  music: 0.25,
  muted: false,
};

const DEFAULT_GRAPHICS: GraphicsSettings = {
  quality: 'medium',
  shadows: true,
  vegetationScale: 0.9,
  mouseSensitivity: 1.0,
  invertY: false,
};

export default function App() {
  const [route, setRoute] = useState<AppRoute>('home');
  const [projects, setProjects] = useState<SavedWorldProject[]>([
    createProjectFromBlueprint(LOST_KINGDOM_BLUEPRINT),
  ]);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    LOST_KINGDOM_BLUEPRINT.id
  );
  const [pendingPrompt, setPendingPrompt] = useState<string>('');
  const [audio, setAudio] = useState<AudioSettings>(DEFAULT_AUDIO);
  const [graphics, setGraphics] = useState<GraphicsSettings>(DEFAULT_GRAPHICS);
  const [multiplayer, setMultiplayer] = useState<MultiplayerSessionConfig>({
    enabled: false,
    serverUrl: '',
    roomCode: '',
    playerName: 'Wayfarer',
    status: 'offline_singleplayer',
  });

  useEffect(() => {
    ensureDemoWorldSeeded().then((seeded) => {
      if (seeded.length > 0) {
        setProjects(seeded);
        setActiveProjectId(seeded[0].id);
      }
    });
  }, []);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0];

  const handleSaveProject = (next: SavedWorldProject) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === next.id);
      if (exists) return prev.map((p) => (p.id === next.id ? next : p));
      return [next, ...prev];
    });
    saveProject(next);
  };

  const handleCreateFromBlueprint = (blueprint: WorldBlueprint) => {
    const project = createProjectFromBlueprint(blueprint);
    handleSaveProject(project);
    setActiveProjectId(project.id);
    setRoute('play');
  };

  const handleOpenProject = (
    project: SavedWorldProject,
    mode: 'play' | 'editor'
  ) => {
    setActiveProjectId(project.id);
    setRoute(mode);
  };

  const handleQuickPlay = () => {
    const kingdom = projects.find((p) => p.id === LOST_KINGDOM_BLUEPRINT.id);
    if (kingdom) {
      setActiveProjectId(kingdom.id);
    } else {
      const fresh = createProjectFromBlueprint(LOST_KINGDOM_BLUEPRINT);
      handleSaveProject(fresh);
      setActiveProjectId(fresh.id);
    }
    setRoute('play');
  };

  const handleDuplicate = (project: SavedWorldProject) => {
    const id = `${project.blueprint.id}-copy-${Date.now().toString(36)}`;
    const clone: SavedWorldProject = {
      ...structuredClone(project),
      id,
      blueprint: {
        ...structuredClone(project.blueprint),
        id,
        name: `${project.blueprint.name} (Copy)`,
      },
      lastPlayedAt: new Date().toISOString(),
    };
    handleSaveProject(clone);
  };

  const handleRename = (projectId: string, name: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    handleSaveProject({
      ...target,
      blueprint: { ...target.blueprint, name },
    });
  };

  const handleDelete = (projectId: string) => {
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== projectId);
      if (activeProjectId === projectId && next[0]) {
        setActiveProjectId(next[0].id);
      }
      return next;
    });
    deleteProject(projectId);
  };

  const handleRestoreVersion = (projectId: string, versionId: string) => {
    const proj = projects.find((p) => p.id === projectId);
    const snap = proj?.history.find((h) => h.id === versionId);
    if (!proj || !snap) return;
    handleSaveProject(
      addVersionSnapshot(
        { ...proj, blueprint: structuredClone(snap.blueprint) },
        `Restored "${snap.label}"`
      )
    );
  };

  const handleSpawnAsset = (assetId: string) => {
    const asset = ASSET_LIBRARY_ITEMS.find((a) => a.id === assetId);
    if (!asset || !activeProject) return;
    const angle = Math.random() * Math.PI * 2;
    const dist = 12 + Math.random() * 14;
    const newEntity: WorldEntity = {
      id: `${asset.kind}_${Date.now().toString(36)}`,
      name: asset.name,
      category: asset.category,
      kind: asset.kind,
      position: {
        x: Number((Math.cos(angle) * dist).toFixed(1)),
        y: asset.kind === 'dragon' ? 12 : 0,
        z: Number((10 + Math.sin(angle) * dist).toFixed(1)),
      },
      rotationY: 0,
      scale: 1,
      collisionRadius: asset.collisionRadius,
      interactable: asset.category !== 'structure',
      hostile: asset.kind === 'enemy' || asset.kind === 'golem' || asset.kind === 'dragon',
      health: asset.kind === 'dragon' ? 180 : 65,
      maxHealth: asset.kind === 'dragon' ? 180 : 65,
      damage: 12,
      patrolRadius: asset.category === 'npc' ? 8 : undefined,
      rewardGold: asset.kind === 'chest' ? 100 : asset.kind === 'crystal' ? 25 : undefined,
      rewardItem: asset.kind === 'chest' ? 'Ancient Relic' : asset.kind === 'crystal' ? 'Arcane Crystal' : undefined,
    };
    handleSaveProject(
      addVersionSnapshot(
        {
          ...activeProject,
          blueprint: {
            ...activeProject.blueprint,
            entities: [...activeProject.blueprint.entities, newEntity],
          },
        },
        `Added ${asset.name} from Asset Library`
      )
    );
  };

  const handleResetDemo = () => {
    const fresh = createProjectFromBlueprint(LOST_KINGDOM_BLUEPRINT);
    handleSaveProject(fresh);
    setActiveProjectId(fresh.id);
    setRoute('play');
  };

  return (
    <div className="min-h-screen bg-[#090b0f] text-[#eef1f6]">
      <Navbar
        route={route}
        onNavigate={setRoute}
        onQuickPlay={handleQuickPlay}
        activeWorldName={activeProject?.blueprint.name}
      />

      {route === 'home' && (
        <HomeView
          projects={projects}
          graphics={graphics}
          onStartGenerate={(prompt) => {
            setPendingPrompt(prompt);
            setRoute('create');
          }}
          onOpenProject={handleOpenProject}
          onSelectTemplate={handleCreateFromBlueprint}
        />
      )}

      {route === 'create' && (
        <CreateWorldView
          initialPrompt={pendingPrompt}
          onWorldGenerated={handleCreateFromBlueprint}
        />
      )}

      {route === 'worlds' && (
        <MyWorldsView
          projects={projects}
          activeProjectId={activeProjectId}
          onOpenProject={handleOpenProject}
          onDuplicate={handleDuplicate}
          onRename={handleRename}
          onDelete={handleDelete}
          onImportProject={(proj) => {
            handleSaveProject(proj);
            setActiveProjectId(proj.id);
          }}
          onRestoreVersion={handleRestoreVersion}
        />
      )}

      {route === 'play' && activeProject && (
        <PlayViewport
          project={activeProject}
          graphics={graphics}
          audioSettings={audio}
          onUpdateAudio={(next) => {
            setAudio(next);
            soundEngine.applySettings(next);
          }}
          onSaveProject={handleSaveProject}
          onOpenEditor={() => setRoute('editor')}
          onExitHome={() => setRoute('home')}
        />
      )}

      {route === 'editor' && activeProject && (
        <EditorView
          project={activeProject}
          graphics={graphics}
          onSaveProject={handleSaveProject}
          onEnterPlay={() => setRoute('play')}
        />
      )}

      {route === 'assets' && activeProject && (
        <AssetLibraryView
          activeWorldName={activeProject.blueprint.name}
          onSpawnAsset={handleSpawnAsset}
        />
      )}

      {route === 'settings' && (
        <SettingsView
          audio={audio}
          graphics={graphics}
          multiplayer={multiplayer}
          onUpdateAudio={(next) => {
            setAudio(next);
            soundEngine.applySettings(next);
          }}
          onUpdateGraphics={setGraphics}
          onUpdateMultiplayer={setMultiplayer}
          onResetDemoData={handleResetDemo}
        />
      )}
    </div>
  );
}
