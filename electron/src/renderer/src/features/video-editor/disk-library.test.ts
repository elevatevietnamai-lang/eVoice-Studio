import { describe, expect, it, vi } from 'vitest';
import {
  MIGRATED_KEY,
  createSaver,
  duplicateOnDisk,
  migrateBrowserProjects,
  openOnDisk,
  type ImportEntry,
  type ProjectStore,
} from './disk-library';
import { LIBRARY_KEY, createProject, projectKey, saveLibraryProject, type Library } from './library';
import { PROJECT_KEY, emptyProject, serializeProject, type EditorProject } from './project';

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
}

/** The backend's rules in memory: imports never overwrite, a missing id reads null. */
function memoryDisk(options: { failImport?: boolean } = {}) {
  const files = new Map<string, string>();
  let library: Library = { version: 1, current: null, projects: [] };
  const upsert = (id: string, project: EditorProject) => {
    files.set(id, serializeProject(project));
    const known = library.projects.find((item) => item.id === id);
    const summary = { id, name: project.name, shape: project.shape, createdAt: 1, updatedAt: 2, openedAt: known?.openedAt ?? 1 };
    library = { ...library, projects: known ? library.projects.map((item) => (item.id === id ? summary : item)) : [...library.projects, summary] };
  };
  const store: ProjectStore = {
    list: async () => library,
    get: async (id) => (files.has(id) ? (JSON.parse(files.get(id)!) as EditorProject) : null),
    save: vi.fn(async (id: string, project: EditorProject) => {
      upsert(id, project);
      return library;
    }),
    open: async (id) => {
      library = { ...library, current: id, projects: library.projects.map((item) => (item.id === id ? { ...item, openedAt: 9 } : item)) };
      return library;
    },
    remove: async (id) => {
      files.delete(id);
      library = { ...library, projects: library.projects.filter((item) => item.id !== id) };
      return library;
    },
    importProjects: vi.fn(async (entries: ImportEntry[], current: string | null) => {
      if (options.failImport) throw new Error('offline');
      const imported: string[] = [];
      const skipped: string[] = [];
      for (const entry of entries) {
        if (files.has(entry.id)) skipped.push(entry.id);
        else {
          upsert(entry.id, entry.project);
          imported.push(entry.id);
        }
      }
      if (!library.current && current) library = { ...library, current };
      return { library, imported, skipped, failed: [] };
    }),
  };
  return { store, files };
}

const named = (name: string): EditorProject => ({ ...emptyProject(), name });

describe('migrateBrowserProjects', () => {
  it('copies every library project to disk and keeps the browser copies', async () => {
    const storage = memoryStorage();
    const a = createProject(storage, 1, named('A'));
    const b = createProject(storage, 2, named('B'));
    const disk = memoryDisk();
    const result = await migrateBrowserProjects(disk.store, storage);
    expect(result.imported).toBe(2);
    expect(JSON.parse(disk.files.get(a.opened.id)!).name).toBe('A');
    expect(JSON.parse(disk.files.get(b.opened.id)!).name).toBe('B');
    expect(storage.getItem(MIGRATED_KEY)).toBe('1');
    expect(storage.getItem(projectKey(a.opened.id))).not.toBeNull();
    expect((await disk.store.list()).current).toBe(b.opened.id);
  });

  it('brings the single project of the first editor release along', async () => {
    const storage = memoryStorage({ [PROJECT_KEY]: serializeProject(named('First release')) });
    const disk = memoryDisk();
    await migrateBrowserProjects(disk.store, storage);
    const [file] = [...disk.files.values()];
    expect(JSON.parse(file).name).toBe('First release');
    expect(storage.getItem(PROJECT_KEY)).not.toBeNull();
  });

  it('never overwrites what is already on disk', async () => {
    const storage = memoryStorage();
    const opened = createProject(storage, 1, named('Browser')).opened;
    const disk = memoryDisk();
    disk.files.set(opened.id, serializeProject(named('Disk')));
    await migrateBrowserProjects(disk.store, storage);
    expect(JSON.parse(disk.files.get(opened.id)!).name).toBe('Disk');
  });

  it('retries next time when the import failed, and runs once after it worked', async () => {
    const storage = memoryStorage();
    createProject(storage, 1, named('A'));
    await expect(migrateBrowserProjects(memoryDisk({ failImport: true }).store, storage)).rejects.toThrow();
    expect(storage.getItem(MIGRATED_KEY)).toBeNull();
    const disk = memoryDisk();
    await migrateBrowserProjects(disk.store, storage);
    await migrateBrowserProjects(disk.store, storage);
    expect(disk.store.importProjects).toHaveBeenCalledTimes(1);
  });

  it('with nothing in the browser, only marks the migration done', async () => {
    const storage = memoryStorage();
    const disk = memoryDisk();
    await migrateBrowserProjects(disk.store, storage);
    expect(disk.store.importProjects).not.toHaveBeenCalled();
    expect(storage.getItem(MIGRATED_KEY)).toBe('1');
    expect(storage.getItem(LIBRARY_KEY)).toBeNull();
  });

  it('keeps edits saved after the library was created', async () => {
    const storage = memoryStorage();
    const opened = createProject(storage, 1).opened;
    saveLibraryProject(storage, { ...opened, project: named('Edited') }, 5);
    const disk = memoryDisk();
    await migrateBrowserProjects(disk.store, storage);
    expect(JSON.parse(disk.files.get(opened.id)!).name).toBe('Edited');
  });
});

describe('openOnDisk', () => {
  it('opens the current project, else the newest readable one, else a new one', async () => {
    const disk = memoryDisk();
    await disk.store.save('a', named('A'));
    await disk.store.open('a');
    expect((await openOnDisk(disk.store)).opened.project.name).toBe('A');
    await disk.store.save('b', named('B'));
    expect((await openOnDisk(disk.store, 'b')).opened.id).toBe('b');
    disk.files.clear();
    const fresh = await openOnDisk(disk.store, 'b');
    expect(fresh.opened.project.name).toBe('');
    expect(disk.files.has(fresh.opened.id)).toBe(true);
  });

  it('duplicates without opening the copy', async () => {
    const disk = memoryDisk();
    await disk.store.save('a', named('A'));
    await disk.store.open('a');
    const { library, copyId } = await duplicateOnDisk(disk.store, named('A'), 'A copy');
    expect(library.current).toBe('a');
    expect(JSON.parse(disk.files.get(copyId)!).name).toBe('A copy');
  });
});

describe('createSaver', () => {
  it('writes only the newest version, one at a time, in order', async () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    let release: () => void = () => {};
    const store = {
      save: vi.fn(
        (_id: string, project: EditorProject) =>
          new Promise<Library>((resolve) => {
            writes.push(project.name);
            release = () => resolve({ version: 1, current: null, projects: [] });
          }),
      ),
    } as unknown as ProjectStore;
    const results: (Library | null)[] = [];
    const saver = createSaver(store, (library) => results.push(library), 100);
    saver.save({ id: 'p', project: named('1') });
    saver.save({ id: 'p', project: named('2') });
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toEqual(['2']);
    // Two more edits while the first write is still going: only the last follows it.
    saver.save({ id: 'p', project: named('3') });
    saver.save({ id: 'p', project: named('4') });
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toEqual(['2']);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(writes).toEqual(['2', '4']);
    const flushed = saver.flush();
    release();
    await flushed;
    expect(results).toHaveLength(2);
    vi.useRealTimers();
  });

  it('flush writes a pending version at once', async () => {
    const store = { save: vi.fn(async () => ({ version: 1, current: null, projects: [] })) } as unknown as ProjectStore;
    const failures: (Library | null)[] = [];
    const saver = createSaver(store, (library) => failures.push(library), 10_000);
    saver.save({ id: 'p', project: named('x') });
    await saver.flush();
    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it('reports a failed write as null', async () => {
    const store = { save: vi.fn(async () => Promise.reject(new Error('disk full'))) } as unknown as ProjectStore;
    const results: (Library | null)[] = [];
    const saver = createSaver(store, (library) => results.push(library), 0);
    saver.save({ id: 'p', project: named('x') });
    await saver.flush();
    expect(results).toEqual([null]);
  });
});
