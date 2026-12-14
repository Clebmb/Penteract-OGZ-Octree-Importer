/**
 * OGZ02 — the reader that puts the sections in the engine's order.
 *
 * `load_world()` reads: header → vars → game name and extras → texture MRU → entities → slots → octree →
 * lightmaps → PVS → blendmap. This function reads the same order and returns everything, plus how many bytes each
 * section used, so the report can show that the file was consumed exactly.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import { readEntities, type OgzEntity } from "./entities";
import { OGZ_LIMITS, inflateMap } from "./gzip";
import { readHeader, type OgzHeader } from "./header";
import { readOctree, type OgzOctree } from "./octree";
import { readBlendmap, readLightmaps, readPvs, type OgzBlendmap, type OgzLightmaps, type OgzPvs } from "./tail";
import { readGameIdentity, readTextureMru, readVars, type OgzGameIdentity, type OgzVar } from "./vars";
import { readVarSlots, type OgzVSlot } from "./vslots";

export interface OgzSectionBytes {
  readonly header: number;
  readonly vars: number;
  readonly game: number;
  readonly mru: number;
  readonly entities: number;
  readonly slots: number;
  readonly octree: number;
  readonly lightmaps: number;
  readonly pvs: number;
  readonly blendmap: number;
}

export interface OgzMap {
  readonly header: OgzHeader;
  readonly vars: readonly OgzVar[];
  readonly game: OgzGameIdentity;
  readonly textureMru: readonly number[];
  readonly entities: readonly OgzEntity[];
  readonly slots: readonly OgzVSlot[];
  readonly octree: OgzOctree;
  readonly lightmaps: OgzLightmaps;
  readonly pvs: OgzPvs | null;
  readonly blendmap: OgzBlendmap | null;
  readonly sections: OgzSectionBytes;
  readonly compressedBytes: number;
  readonly uncompressedBytes: number;
  readonly wasGzip: boolean;
  /** Bytes the engine would have left over. Always 0 for a map the engine itself wrote. */
  readonly leftoverBytes: number;
}

export interface ReadOgzOptions {
  readonly maxCubes?: number;
  readonly maxEntities?: number;
  readonly maxWorldSize?: number;
}

export async function readOgzMap(input: Uint8Array, options: ReadOgzOptions = {}): Promise<OgzMap> {
  const inflated = await inflateMap(input);
  const f = new ByteReader(inflated.data, "map");

  const header = readHeader(f);
  const maxWorld = options.maxWorldSize ?? OGZ_LIMITS.maxWorldSize;
  if (header.worldSize > maxWorld)
    throw new OgzError(
      "too-big",
      `The map is ${header.worldSize} units across; this importer reads up to ${maxWorld}.`,
      12,
    );
  const maxEntities = options.maxEntities ?? OGZ_LIMITS.maxEntities;
  if (header.numEntities > maxEntities)
    throw new OgzError(
      "bad-header",
      `The map carries ${header.numEntities} entities; the limit is ${maxEntities}.`,
      16,
    );

  const varsStart = f.offset;
  const vars = header.numVars > 0 ? readVars(f, header.numVars) : [];
  const varsBytes = f.offset - varsStart;

  const gameStart = f.offset;
  const game = readGameIdentity(f, header.version);
  const gameBytes = f.offset - gameStart;

  const mruStart = f.offset;
  const textureMru = readTextureMru(f, header.version);
  const mruBytes = f.offset - mruStart;

  const entitiesStart = f.offset;
  const entities = readEntities(f, header.numEntities, game.game, game.entityExtraBytes, header.worldSize);
  const entitiesBytes = f.offset - entitiesStart;

  const slotsStart = f.offset;
  const slots = header.numVarSlots > 0 ? readVarSlots(f, header.numVarSlots) : [];
  const slotsBytes = f.offset - slotsStart;

  const octree = readOctree(f, header);
  const maxCubes = options.maxCubes ?? OGZ_LIMITS.maxCubes;
  if (octree.stats.leaves > maxCubes)
    throw new OgzError("too-big", `The map holds ${octree.stats.leaves} cubes; the limit is ${maxCubes}.`);

  const lightmaps = readLightmaps(f, header);
  const pvs = readPvs(f, header);
  const blendmap = readBlendmap(f, header);

  return Object.freeze({
    header,
    vars: Object.freeze(vars),
    game,
    textureMru: Object.freeze(textureMru),
    entities: Object.freeze(entities),
    slots: Object.freeze(slots),
    octree,
    lightmaps,
    pvs,
    blendmap,
    sections: Object.freeze({
      header: header.bytes,
      vars: varsBytes,
      game: gameBytes,
      mru: mruBytes,
      entities: entitiesBytes,
      slots: slotsBytes,
      octree: octree.stats.bytes,
      lightmaps: lightmaps.bytes,
      pvs: pvs?.bytes ?? 0,
      blendmap: blendmap?.bytes ?? 0,
    }),
    compressedBytes: inflated.compressedBytes,
    uncompressedBytes: inflated.uncompressedBytes,
    wasGzip: inflated.gzip,
    leftoverBytes: f.remaining,
  });
}
