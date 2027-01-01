import {
  createDefaultPlayerState,
  LOST_KINGDOM_BLUEPRINT,
} from '../data/demoWorld';
import {
  SavedWorldProject,
  WorldBlueprint,
  WorldVersionSnapshot,
} from '../types/world';

const DB_NAME = 'worldforge_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function createProjectFromBlueprint(
  blueprint: WorldBlueprint
): SavedWorldProject {
  const now = new Date().toISOString();
  return {
    id: blueprint.id,
    blueprint: structuredClone(blueprint),
    playerState: createDefaultPlayerState(blueprint.spawn),
    history: [
      {
        id: `ver_${Date.now()}`,
        label: 'Initial World Generation',
        timestamp: now,
        blueprint: structuredClone(blueprint),
      },
    ],
    modificationLog: [`Created "${blueprint.name}"`],
    lastPlayedAt: now,
  };
}

export async function listProjects(): Promise<SavedWorldProject[]> {
  try {
    const db = await openDB();
    return await new Promise<SavedWorldProject[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const store = tx.objectStore(STORE_PROJECTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as SavedWorldProject[];
        rows.sort((a, b) => (b.lastPlayedAt || '').localeCompare(a.lastPlayedAt || ''));
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [createProjectFromBlueprint(LOST_KINGDOM_BLUEPRINT)];
  }
}

export async function saveProject(project: SavedWorldProject): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const store = tx.objectStore(STORE_PROJECTS);
      const updated = {
        ...project,
        lastPlayedAt: new Date().toISOString(),
        blueprint: {
          ...project.blueprint,
          updatedAt: new Date().toISOString(),
        },
      };
      const req = store.put(updated);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Fallback silent if IndexedDB unavailable in private iframe
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const req = tx.objectStore(STORE_PROJECTS).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}

export async function ensureDemoWorldSeeded(): Promise<SavedWorldProject[]> {
  const existing = await listProjects();
  if (existing.length > 0) return existing;
  const demo = createProjectFromBlueprint(LOST_KINGDOM_BLUEPRINT);
  await saveProject(demo);
  return [demo];
}

export function addVersionSnapshot(
  project: SavedWorldProject,
  label: string
): SavedWorldProject {
  const snap: WorldVersionSnapshot = {
    id: `ver_${Date.now().toString(36)}`,
    label,
    timestamp: new Date().toISOString(),
    blueprint: structuredClone(project.blueprint),
  };
  return {
    ...project,
    blueprint: {
      ...project.blueprint,
      version: project.blueprint.version + 1,
      updatedAt: snap.timestamp,
    },
    history: [snap, ...project.history].slice(0, 12),
    modificationLog: [`${label}`, ...project.modificationLog].slice(0, 30),
  };
}

export function exportBlueprintJson(project: SavedWorldProject): void {
  const payload = {
    format: 'worldforge-ai-project',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    project,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.blueprint.id || 'worldforge-world'}.worldforge.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
