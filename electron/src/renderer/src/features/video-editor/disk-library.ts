/**
 * The editor's project library on disk: the backend keeps every project as a
 * JSON file in the user's data folder (`/editor/projects`). Earlier releases
 * kept projects in `localStorage` (`library.ts`); `migrateBrowserProjects`
 * copies those to disk once and leaves the old entries as they were, so going
 * back to an older build still finds them.
 *
 * Saving is a single-flight queue: edits arrive faster than disk writes, so
 * only the newest version waits, and an older write never lands after a
 * newer one.
 */
import { apiJson } from '@/lib/api/client';
import { LIBRARY_KEY, readLibrary, readProject, recentProjects, type Library, type LibraryStorage, type OpenProject } from './library';
import { PROJECT_KEY, emptyProject, newId, parseProject, safeStorage, serializeProject, type EditorProject } from './project';

/** Set once every browser project is safely on disk. */
export const MIGRATED_KEY = 'voicestudio.editor.disk.v1';

export interface ImportEntry {
  id: string;
  project: EditorProject;
  summary?: Library['projects'][number];
}

export interface ImportResult {
  library: Library;
  imported: string[];
  skipped: string[];
  failed: string[];
}

/** What the editor needs from the backend; tests pass an in-memory one. */
export interface ProjectStore {
  list(): Promise<Library>;
  get(id: string): Promise<EditorProject | null>;
  save(id: string, project: EditorProject): Promise<Library>;
  open(id: string): Promise<Library>;
  remove(id: string): Promise<Library>;
  importProjects(entries: ImportEntry[], current: string | null): Promise<ImportResult>;
}

/** A project read back from disk, normalized the way the editor reads any saved project. */
const normalized = (project: unknown): EditorProject | null => parseProject(JSON.stringify(project));

export const diskStore: ProjectStore = {
  list: () => apiJson<Library>('/editor/projects'),
  async get(id) {
    try {
      const result = await apiJson<{ project: unknown }>(`/editor/projects/${encodeURIComponent(id)}`);
      return normalized(result.project);
    } catch {
      return null;
    }
  },
  save: (id, project) =>
    apiJson<Library>(`/editor/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      // Decoded audio buffers never belong on disk.
      body: `{"project":${serializeProject(project)}}`,
    }),
  open: (id) => apiJson<Library>(`/editor/projects/${encodeURIComponent(id)}/open`, { method: 'POST' }),
  remove: (id) => apiJson<Library>(`/editor/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importProjects: (entries, current) =>
    apiJson<ImportResult>('/editor/projects/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projects: entries.map((entry) => ({ ...entry, project: JSON.parse(serializeProject(entry.project)) })),
        current,
      }),
    }),
};

function migrated(storage: LibraryStorage | null): boolean {
  try {
    return storage?.getItem(MIGRATED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Copies the projects kept in browser storage to disk, once. Projects that
 * are already on disk are never overwritten. The browser entries stay; the
 * flag is set only when the import went through, so a failed attempt is
 * retried the next time the editor opens.
 */
export async function migrateBrowserProjects(
  store: ProjectStore,
  storage: LibraryStorage | null = safeStorage(),
): Promise<{ imported: number }> {
  if (!storage || migrated(storage)) return { imported: 0 };
  let hasBrowserProjects = false;
  try {
    hasBrowserProjects = storage.getItem(LIBRARY_KEY) !== null || storage.getItem(PROJECT_KEY) !== null;
  } catch {
    return { imported: 0 };
  }
  const entries: ImportEntry[] = [];
  let current: string | null = null;
  if (hasBrowserProjects) {
    // readLibrary also folds in the single project of the first editor release.
    const library = readLibrary(storage);
    current = library.current;
    for (const summary of recentProjects(library)) {
      const project = readProject(storage, summary.id);
      if (project) entries.push({ id: summary.id, project, summary });
    }
  }
  if (entries.length) {
    const result = await store.importProjects(entries, current);
    // An entry the backend could not take keeps the flag off: nothing is lost,
    // and the next open tries again.
    if (result.failed.length) return { imported: result.imported.length };
    storage.setItem(MIGRATED_KEY, '1');
    return { imported: result.imported.length };
  }
  storage.setItem(MIGRATED_KEY, '1');
  return { imported: 0 };
}

/** A new empty (or given) project, saved and opened. */
export async function createOnDisk(
  store: ProjectStore,
  base: EditorProject = emptyProject(),
): Promise<{ library: Library; opened: OpenProject }> {
  const id = newId();
  await store.save(id, base);
  const library = await store.open(id);
  return { library, opened: { id, project: base } };
}

/**
 * Opens a project; falls back to the most recent one, or a new project, when
 * `id` is gone or unreadable.
 */
export async function openOnDisk(
  store: ProjectStore,
  id: string | null = null,
): Promise<{ library: Library; opened: OpenProject }> {
  const library = await store.list();
  const candidates = [id ?? library.current, ...recentProjects(library).map((item) => item.id)].filter(
    (item, index, all): item is string => !!item && all.indexOf(item) === index,
  );
  for (const candidate of candidates) {
    const project = await store.get(candidate);
    if (!project) continue;
    return { library: await store.open(candidate), opened: { id: candidate, project } };
  }
  return createOnDisk(store);
}

/** A copy of a project under `name`; it does not open. Both point at the same media. */
export async function duplicateOnDisk(
  store: ProjectStore,
  project: EditorProject,
  name: string,
): Promise<{ library: Library; copyId: string }> {
  const copyId = newId();
  const library = await store.save(copyId, { ...structuredClone(project), name });
  return { library, copyId };
}

export interface Saver {
  /** Queues the newest version of a project. */
  save(doc: OpenProject): void;
  /** Resolves once every queued version is on disk (or failed). */
  flush(): Promise<void>;
}

/**
 * Saves after `delayMs` of quiet, one write at a time, always the newest
 * version. `onResult` hears each write's library, or null when it failed.
 */
export function createSaver(
  store: ProjectStore,
  onResult: (library: Library | null, doc: OpenProject) => void,
  delayMs = 400,
): Saver {
  let pending: OpenProject | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;

  const run = async (): Promise<void> => {
    while (pending) {
      const doc = pending;
      pending = null;
      try {
        onResult(await store.save(doc.id, doc.project), doc);
      } catch {
        onResult(null, doc);
      }
    }
  };
  const start = () => {
    timer = null;
    if (running) return;
    running = run().finally(() => {
      running = null;
      if (pending) start();
    });
  };
  return {
    save(doc) {
      pending = doc;
      if (timer) clearTimeout(timer);
      timer = setTimeout(start, delayMs);
    },
    async flush() {
      if (timer) {
        clearTimeout(timer);
        start();
      }
      while (running) await running;
    },
  };
}

/** Saves of the open editor, flushed when the desktop app quits (app.tsx). */
const openSavers = new Set<Saver>();

export function trackSaver(saver: Saver): () => void {
  openSavers.add(saver);
  return () => openSavers.delete(saver);
}

export async function flushEditorSaves(): Promise<void> {
  await Promise.all([...openSavers].map((saver) => saver.flush()));
}
