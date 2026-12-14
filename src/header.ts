/**
 * OGZ02 — the header, with the three shapes `load_world()` reads.
 *
 * `worldio.cpp` reads seven ints, then either the 168-byte compatibility tail (version ≤ 28), two ints (version 29)
 * or three ints (version ≥ 30). The version is the only thing that selects the shape, so a map cannot be read with
 * the wrong one.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import {
  OGZ_MAGIC,
  OGZ_MAX_VERSION,
  OGZ_MIN_VERSION,
  hasVarSlots,
} from "./format";

export interface OgzCompatibilityHeader {
  readonly lightPrecision: number;
  readonly lightError: number;
  readonly lightLod: number;
  readonly ambient: number;
  readonly waterColour: number;
  readonly blendmap: number;
  readonly lerpAngle: number;
  readonly lerpSubdiv: number;
  readonly lerpSubdivSize: number;
  readonly bumpError: number;
  readonly skyLight: number;
  readonly lavaColour: number;
  readonly waterfallColour: number;
  readonly mapTitle: string;
}

export interface OgzHeader {
  readonly magic: string;
  readonly version: number;
  readonly headerSize: number;
  readonly worldSize: number;
  readonly numEntities: number;
  readonly numPvs: number;
  readonly lightmaps: number;
  readonly blendmap: number;
  readonly numVars: number;
  readonly numVarSlots: number;
  /** Present for version ≤ 28 only: the old header carried the map's settings here. */
  readonly compatibility: OgzCompatibilityHeader | null;
  /** Bytes the header occupied, so the report can prove where the sections start. */
  readonly bytes: number;
}

const packedColour = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

export function readHeader(f: ByteReader): OgzHeader {
  const start = f.offset;
  const magic = f.text(4, "the magic");
  if (magic !== OGZ_MAGIC)
    throw new OgzError("not-ogz", `This is not an octree map: it starts with "${magic}", not "OCTA".`, start);
  const version = f.i32("the map version");
  if (version < 1 || version > 4096)
    throw new OgzError("bad-header", `The map version ${version} is not a version any Cube 2 map uses.`, start + 4);
  if (version > OGZ_MAX_VERSION)
    throw new OgzError(
      "newer-version",
      `This map is version ${version}. The importer reads versions ${OGZ_MIN_VERSION} to ${OGZ_MAX_VERSION}.`,
      start + 4,
    );
  if (version < OGZ_MIN_VERSION)
    throw new OgzError(
      "old-version",
      `This map is version ${version}. Open it once in the game that made it and save it again, then import the new file.`,
      start + 4,
    );

  const headerSize = f.i32("the header size");
  const worldSize = f.i32("the world size");
  const numEntities = f.i32("the entity count");
  const numPvs = f.i32("the PVS count");
  const lightmaps = f.i32("the lightmap count");

  if (worldSize <= 0 || worldSize > 1 << 20 || (worldSize & (worldSize - 1)) !== 0)
    throw new OgzError(
      "bad-header",
      `The map's world size ${worldSize} is not a power of two, so the octree cannot be read.`,
      start + 12,
    );
  if (numEntities < 0 || numEntities > 1 << 20)
    throw new OgzError("bad-header", `The map says it has ${numEntities} entities.`, start + 16);
  if (numPvs < 0 || numPvs > 1 << 26)
    throw new OgzError("bad-header", `The map says it has ${numPvs} view cells.`, start + 20);
  if (lightmaps < 0 || lightmaps > 1 << 24)
    throw new OgzError("bad-header", `The map says it has ${lightmaps} lightmaps.`, start + 24);

  let blendmap = 0;
  let numVars = 0;
  let numVarSlots = 0;
  let compatibility: OgzCompatibilityHeader | null = null;

  if (version <= 28) {
    // sizeof(compatheader) - 7*sizeof(int) = 168 bytes.
    const at = f.offset;
    const lightPrecision = f.i32("lightprecision");
    const lightError = f.i32("lighterror");
    const lightLod = f.i32("lightlod");
    const ambient = f.u8("ambient");
    const water = f.bytes(3, "watercolour");
    blendmap = f.u8("blendmap");
    const lerpAngle = f.u8("lerpangle");
    const lerpSubdiv = f.u8("lerpsubdiv");
    const lerpSubdivSize = f.u8("lerpsubdivsize");
    const bumpError = f.u8("bumperror");
    const sky = f.bytes(3, "skylight");
    const lava = f.bytes(3, "lavacolour");
    const waterfall = f.bytes(3, "waterfallcolour");
    f.skip(10, "the reserved header bytes");
    const title = f.text(128, "maptitle");
    if (f.offset - at !== 168)
      throw new OgzError("bad-header", "The compatibility header is the wrong size.", at);
    compatibility = Object.freeze({
      lightPrecision,
      lightError,
      lightLod,
      ambient,
      waterColour: packedColour(water[0], water[1], water[2]),
      blendmap,
      lerpAngle,
      lerpSubdiv,
      lerpSubdivSize,
      bumpError,
      skyLight: packedColour(sky[0], sky[1], sky[2]),
      lavaColour: packedColour(lava[0], lava[1], lava[2]),
      waterfallColour: packedColour(waterfall[0], waterfall[1], waterfall[2]),
      mapTitle: title.replace(/\0.*$/s, "").trim(),
    });
  } else {
    blendmap = f.i32("blendmap");
    numVars = f.i32("the variable count");
    if (numVars < 0 || numVars > 1 << 20)
      throw new OgzError("bad-header", `The map says it has ${numVars} variables.`, f.offset - 4);
    if (hasVarSlots(version)) numVarSlots = f.i32("the texture slot count");
    if (numVarSlots < 0 || numVarSlots > 1 << 22)
      throw new OgzError("bad-header", `The map says it has ${numVarSlots} texture slots.`, f.offset - 4);
  }

  return Object.freeze({
    magic,
    version,
    headerSize,
    worldSize,
    numEntities,
    numPvs,
    lightmaps,
    blendmap,
    numVars,
    numVarSlots,
    compatibility,
    bytes: f.offset - start,
  });
}
