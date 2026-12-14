/**
 * OGZ11 — imported maps survive a reload.
 *
 * The host owns the map browser, so this module owns the record a plugin keeps about each import: the name, the source
 * path, the counts and the missing list. It writes one JSON document into a storage the caller supplies (the host's
 * plugin data store, or `localStorage`), so a reload — and a restart — finds the same maps.
 */
import type { OgzReport } from "./import";

export const OGZ_ARCHIVE_KEY = "penteract.ogz-importer.maps.v1";

export interface OgzArchiveStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
}

export interface ArchivedMap {
  /** A stable id from the source path, so reimporting a map replaces its record. */
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly sourcePath: string;
  readonly version: number;
  readonly game: string;
  readonly worldSize: number;
  readonly importedAt: string;
  readonly cubes: number;
  readonly faces: number;
  readonly triangles: number;
  readonly chunks: number;
  readonly texturesFound: number;
  readonly texturesMissing: number;
  readonly models: number;
  readonly sounds: number;
  readonly objects: number;
  readonly scripts: number;
  readonly missing: number;
}

export interface OgzArchive {
  list(): readonly ArchivedMap[];
  add(record: ArchivedMap): ArchivedMap;
  remove(id: string): boolean;
  clear(): void;
  get(id: string): ArchivedMap | null;
}

export const archiveIdFor = (sourcePath: string, name: string): string => {
  const source = sourcePath || name;
  let hash = 0;
  for (let i = 0; i < source.length; i += 1) hash = (hash * 31 + source.charCodeAt(i)) >>> 0;
  return `ogz-${hash.toString(16)}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32)}`;
};

export function recordFromReport(report: OgzReport, importedAt: string): ArchivedMap {
  return Object.freeze({
    id: archiveIdFor(report.map.path, report.map.name),
    name: report.map.name,
    title: report.map.title,
    sourcePath: report.map.path,
    version: report.map.version,
    game: report.map.game,
    worldSize: report.map.worldSize,
    importedAt,
    cubes: report.geometry.cubes,
    faces: report.geometry.faces,
    triangles: report.geometry.triangles,
    chunks: report.geometry.chunks,
    texturesFound: report.textures.found,
    texturesMissing: report.textures.missing.length,
    models: report.models.resolved,
    sounds: report.sounds.sounds.filter((sound) => sound.file).length,
    objects: report.objects.total,
    scripts: report.scripts.files,
    missing: report.missing.length,
  });
}

export const memoryArchiveStorage = (): OgzArchiveStorage => {
  const store = new Map<string, string>();
  return {
    read: (key) => store.get(key) ?? null,
    write: (key, value) => {
      store.set(key, value);
    },
  };
};

/**
 * The browser's own storage, so a reload and a restart both find the archive. A browser with no storage (or one that
 * refuses the write) gets an archive in memory: the panel still works for this session, and nothing throws.
 */
export const browserArchiveStorage = (): OgzArchiveStorage => {
  let fallback: string | null = null;
  const available = (): Storage | null => {
    try {
      const storage = (globalThis as { localStorage?: Storage }).localStorage;
      if (!storage) return null;
      const probe = "penteract.ogz-importer.probe";
      storage.setItem(probe, "1");
      storage.removeItem(probe);
      return storage;
    } catch {
      return null;
    }
  };
  const storage = available();
  if (storage) return { read: (key) => storage.getItem(key), write: (key, value) => storage.setItem(key, value) };
  return { read: () => fallback, write: (_key, value) => { fallback = value; } };
};

const isArchived = (value: unknown): value is ArchivedMap => {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.name === "string" && typeof record.worldSize === "number";
};

export function openOgzArchive(storage: OgzArchiveStorage, key = OGZ_ARCHIVE_KEY): OgzArchive {
  const load = (): ArchivedMap[] => {
    const raw = storage.read(key);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isArchived).map((record) => Object.freeze({ ...record }));
    } catch {
      return [];
    }
  };
  let records = load();

  const save = (): void => {
    storage.write(key, JSON.stringify(records));
  };

  return {
    list: () => Object.freeze([...records].sort((a, b) => b.importedAt.localeCompare(a.importedAt))),
    get: (id) => records.find((record) => record.id === id) ?? null,
    add(record) {
      records = [record, ...records.filter((existing) => existing.id !== record.id)];
      save();
      return record;
    },
    remove(id) {
      const before = records.length;
      records = records.filter((record) => record.id !== id);
      if (records.length === before) return false;
      save();
      return true;
    },
    clear() {
      records = [];
      save();
    },
  };
}
