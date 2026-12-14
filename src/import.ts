/**
 * OGZ11 — one call that does the whole import, and one report that names everything.
 *
 * The order is the one the phases need: read the map, build its mesh, read the game's configs, resolve textures,
 * models and sounds, collect the script, then put every part that could not be found into one list with its full path.
 * Nothing is dropped in silence: a texture index no config names, a model folder that is not there, a mapsound line
 * with no file and a texture slot pointing at a missing image all end up in `report.missing`.
 */
import { memoryFileSource, readGameConfigs, type GameConfigs, type OgzFileSource } from "./configs";
import type { OgzEntity } from "./entities";
import { readEnvironment, type OgzEnvironment } from "./environment";
import { buildMapMesh, type MapMesh, type MeshOptions } from "./mesh";
import { summariseMaterials, type MaterialSummary } from "./materials";
import { resolveModel, type ResolvedModel } from "./models";
import { entitiesToObjects, type ObjectSet } from "./objects";
import { readOgzMap, type OgzMap } from "./reader";
import { scaleReport, type ScaleReport } from "./scale";
import { collectScripts, mapConfigPath, type OgzScript } from "./script";
import { resolveSounds, soundTableFrom, type SoundResolution } from "./sounds";
import { resolveTextures, textureTableFrom, type TextureResolution } from "./textures";
import { varText } from "./vars";

export type ImportStage = "read" | "mesh" | "configs" | "textures" | "models" | "sounds" | "script" | "ready";

export interface MissingItem {
  readonly category: "texture" | "material" | "model" | "skin" | "sound" | "music" | "skybox" | "script" | "entity" | "lightmap" | "blendmap";
  readonly what: string;
  /** The full path the importer looked for, or the name the map used when there is no path. */
  readonly path: string;
  readonly searched?: readonly string[];
}

export interface OgzReport {
  readonly map: {
    readonly name: string;
    readonly title: string;
    readonly path: string;
    readonly version: number;
    readonly game: string;
    readonly worldSize: number;
    readonly compressedBytes: number;
    readonly uncompressedBytes: number;
    readonly wasGzip: boolean;
    readonly leftoverBytes: number;
    readonly sections: OgzMap["sections"];
  };
  readonly geometry: MapMesh["stats"] & {
    readonly bounds: MapMesh["bounds"];
    readonly textureIds: readonly number[];
  };
  readonly materials: readonly MaterialSummary[];
  readonly textures: TextureResolution;
  readonly environment: OgzEnvironment;
  readonly objects: {
    readonly total: number;
    readonly byKind: Readonly<Record<string, number>>;
    readonly unknown: ObjectSet["unknown"];
  };
  readonly models: {
    readonly placements: number;
    readonly resolved: number;
    readonly files: readonly string[];
  };
  readonly sounds: SoundResolution;
  readonly scripts: {
    readonly files: number;
    readonly commands: number;
    readonly triggers: number;
    readonly untranslated: number;
    readonly configMissing: boolean;
  };
  readonly scale: ScaleReport;
  readonly missing: readonly MissingItem[];
  readonly notes: readonly string[];
}

export interface OgzImport {
  readonly map: OgzMap;
  readonly mesh: MapMesh;
  readonly textures: TextureResolution;
  readonly materials: readonly MaterialSummary[];
  readonly environment: OgzEnvironment;
  readonly objects: ObjectSet;
  readonly models: ReadonlyMap<number, ResolvedModel>;
  readonly sounds: SoundResolution;
  readonly scripts: OgzScript;
  readonly scale: ScaleReport;
  readonly report: OgzReport;
  /** The game folder's configs, so a second import of the same folder does not read them again. */
  readonly configs: GameConfigs | null;
}

export interface ImportOptions {
  readonly gameFolder?: OgzFileSource | null;
  readonly mapPath?: string | null;
  readonly chunkSize?: number;
  readonly maxFaces?: number;
  readonly onProgress?: (stage: ImportStage, done: number, total: number) => void;
}

export interface ModelTable {
  /** `mapmodel` folders, indexed by the order the configs register them. */
  readonly folders: readonly string[];
  readonly entries: readonly { readonly index: number; readonly folder: string; readonly radius: number; readonly height: number }[];
}

export function modelTableFrom(configs: GameConfigs): ModelTable {
  const entries: ModelTable["entries"][number][] = [];
  for (const command of configs.commands) {
    if (command.command !== "mapmodel") continue;
    // `mapmodel R H T N [SH]`: the folder is the fourth argument.
    const folder = command.args[3];
    if (!folder) continue;
    entries.push(
      Object.freeze({
        index: entries.length,
        folder: folder.replace(/\\/g, "/"),
        radius: Number(command.args[0]) || 0,
        height: Number(command.args[1]) || 0,
      }),
    );
  }
  return Object.freeze({ folders: Object.freeze(entries.map((entry) => entry.folder)), entries: Object.freeze(entries) });
}

const nameFromPath = (path: string | null): string => {
  if (!path) return "Untitled map";
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.(ogz|oct)$/i, "");
};

export async function importOgz(bytes: Uint8Array, options: ImportOptions = {}): Promise<OgzImport> {
  const progress = options.onProgress ?? (() => undefined);
  progress("read", 0, 1);
  const map = await readOgzMap(bytes);
  progress("read", 1, 1);

  const meshOptions: MeshOptions = {
    chunkSize: options.chunkSize,
    maxFaces: options.maxFaces,
    onProgress: (done, total) => progress("mesh", done, total),
  };
  const mesh = buildMapMesh(map.octree, meshOptions);

  progress("configs", 0, 1);
  const folder = options.gameFolder ?? null;
  // With no game folder the map is still imported: the geometry and entities are the map itself, and every name it
  // uses is reported as missing with the path it would have had.
  const fs = folder ?? memoryFileSource({});
  const configs = folder ? readGameConfigs(folder) : null;
  progress("configs", 1, 1);

  progress("textures", 0, 1);
  const table = configs ? textureTableFrom(configs) : textureTableFrom({ files: [], commands: [], missingExecs: [], skipped: [] });
  const textures = resolveTextures(table, fs, mesh.textureIds);
  progress("textures", 1, 1);

  const models = new Map<number, ResolvedModel>();
  const modelTable = configs ? modelTableFrom(configs) : { folders: [], entries: [] };
  const usedModelIndexes = new Set(map.entities.filter((entity) => entity.type === 2).map((entity) => entity.attr2));
  progress("models", 0, Math.max(1, usedModelIndexes.size));
  let modelStep = 0;
  for (const index of usedModelIndexes) {
    const entry = modelTable.entries[index];
    if (!entry) {
      progress("models", ++modelStep, Math.max(1, usedModelIndexes.size));
      continue;
    }
    models.set(index, resolveModel(fs, entry.folder));
    progress("models", ++modelStep, Math.max(1, usedModelIndexes.size));
  }

  progress("sounds", 0, 1);
  const soundTable = configs ? soundTableFrom(configs) : { entries: [], sources: [], refused: [] };
  // The map's music can be a variable (version ≥ 29) or a `mapmusic` line in its own config (the engine runs the config
  // after the world loads). Both are read; a map with neither is not given a track it never named.
  const mapCfg = options.mapPath ? mapConfigPath(options.mapPath) : null;
  const configMusic = configs?.commands
    .filter((command) => command.command === "mapmusic" && command.args[0] && (!mapCfg || command.file === mapCfg))
    .map((command) => command.args[0])
    .pop();
  const varsForSound = configMusic && !varText(map.vars, "mapmusic")
    ? [...map.vars, Object.freeze({ name: "mapmusic", type: "string" as const, value: configMusic })]
    : map.vars;
  const sounds = resolveSounds(soundTable, fs, map.entities, varsForSound);
  progress("sounds", 1, 1);

  progress("script", 0, 1);
  const scripts = collectScripts(folder, { mapPath: options.mapPath ?? null }, configs);
  progress("script", 1, 1);

  const environment = readEnvironment(map.header, map.vars, map.entities, folder);
  const objects = entitiesToObjects(map.entities, {
    sounds: sounds.sounds,
    models,
    modelFolders: modelTable.folders,
  });
  const materials = summariseMaterials(
    mesh.chunks.flatMap((chunk) =>
      chunk.groups.map((group) => ({ texture: group.texture, material: group.material, count: group.count })),
    ),
    new Map(textures.textures.map((texture) => [texture.id, texture.name])),
  );
  const scale = scaleReport(map.header, mesh.bounds);

  const missing: MissingItem[] = [];
  for (const texture of textures.missing) {
    missing.push({ category: "texture", what: `texture ${texture.id}`, path: texture.wanted, searched: texture.searched });
  }
  for (const [index, model] of models) {
    if (!model.file) missing.push({ category: "model", what: `mapmodel ${index}`, path: model.folder, searched: model.searched });
    else if (!model.skin) missing.push({ category: "skin", what: `mapmodel ${index}`, path: model.folder });
  }
  for (const folderName of modelTable.folders) {
    const index = modelTable.entries.find((entry) => entry.folder === folderName)?.index;
    if (index !== undefined && usedModelIndexes.has(index) && !models.has(index))
      missing.push({ category: "model", what: `mapmodel ${index}`, path: folderName });
  }
  for (const sound of sounds.missing) {
    missing.push({ category: "sound", what: `sound ${sound.index}`, path: sound.wanted, searched: sound.searched });
  }
  if (sounds.music && !sounds.music.found) {
    missing.push({ category: "music", what: "mapmusic", path: sounds.music.path ?? "" });
  }
  for (const side of environment.sky.missing) {
    missing.push({ category: "skybox", what: `skybox ${environment.sky.name ?? ""}`, path: side });
  }
  for (const path of scripts.missingExecs) missing.push({ category: "script", what: "exec", path });
  if (scripts.configMissing && (options.mapPath ?? null))
    missing.push({ category: "script", what: "the map's own config", path: options.mapPath ?? "" });
  for (const entry of scripts.untranslated) {
    missing.push({ category: "script", what: `${entry.command} (not translated)`, path: `${entry.file}:${entry.line}` });
  }
  if (map.header.lightmaps > 0) {
    missing.push({
      category: "lightmap",
      what: `${map.header.lightmaps} baked lightmap page${map.header.lightmaps === 1 ? "" : "s"}`,
      path: `${nameFromPath(options.mapPath ?? null)}.ogz`,
    });
  }
  if (map.header.blendmap > 0) {
    missing.push({ category: "blendmap", what: "the texture blend map", path: `${nameFromPath(options.mapPath ?? null)}.ogz` });
  }

  const byKind: Record<string, number> = {};
  for (const object of objects.objects) byKind[object.kind] = (byKind[object.kind] ?? 0) + 1;

  const notes: string[] = [
    `Read with ${map.wasGzip ? "gzip" : "no gzip"}: ${map.uncompressedBytes} bytes of map, ${map.leftoverBytes} left over.`,
    `Every position is an integer in map units; one map unit is one Penteract unit.`,
  ];
  if (map.header.lightmaps > 0)
    notes.push(
      `The map's ${map.header.lightmaps} baked lightmap page${map.header.lightmaps === 1 ? " is" : "s are"} measured and not applied: Penteract lights the map itself.`,
    );
  if (!folder) notes.push("No game folder was chosen, so no config, texture, model or sound could be resolved; each one is listed as missing.");
  if (environment.sky.name && environment.sky.files.length === 0 && folder)
    notes.push(`The skybox "${environment.sky.name}" has no file in this folder; its six sides are listed as missing.`);
  if (models.size > 0)
    notes.push(
      `${Array.from(models.values()).filter((model) => model.file).length} of ${models.size} mapmodel folders were found and their geometry read.`,
    );

  const report: OgzReport = Object.freeze({
    map: Object.freeze({
      name: nameFromPath(options.mapPath ?? null),
      title: varText(map.vars, "maptitle") ?? map.header.compatibility?.mapTitle ?? "",
      path: options.mapPath ?? "",
      version: map.header.version,
      game: map.game.game,
      worldSize: map.header.worldSize,
      compressedBytes: map.compressedBytes,
      uncompressedBytes: map.uncompressedBytes,
      wasGzip: map.wasGzip,
      leftoverBytes: map.leftoverBytes,
      sections: map.sections,
    }),
    geometry: Object.freeze({ ...mesh.stats, bounds: mesh.bounds, textureIds: mesh.textureIds }),
    materials,
    textures,
    environment,
    objects: Object.freeze({ total: objects.objects.length, byKind: Object.freeze(byKind), unknown: objects.unknown }),
    models: Object.freeze({
      placements: usedModelIndexes.size,
      resolved: Array.from(models.values()).filter((model) => model.file).length,
      files: Object.freeze(Array.from(models.values()).map((model) => model.file ?? model.folder)),
    }),
    sounds,
    scripts: Object.freeze({
      files: scripts.files.length,
      commands: scripts.commands,
      triggers: scripts.triggers.length,
      untranslated: scripts.untranslated.length,
      configMissing: scripts.configMissing,
    }),
    scale,
    missing: Object.freeze(missing),
    notes: Object.freeze(notes),
  });

  progress("ready", 1, 1);
  return Object.freeze({
    map,
    mesh,
    textures,
    materials,
    environment,
    objects,
    models,
    sounds,
    scripts,
    scale,
    report,
    configs,
  });
}

/** The entities of a map, for a panel that lists them; kept here so a caller need not reach into the reader. */
export const entitiesOf = (map: OgzMap): readonly OgzEntity[] => map.entities;
