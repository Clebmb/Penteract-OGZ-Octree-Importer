/**
 * OGZ01/OGZ02 — the constants of the format, each one traceable to a line of the engine.
 *
 * Sources: `src/engine/world.h` (`MAPVERSION`), `src/engine/worldio.cpp` (`OCTSAV_*`, `convertoldmaterial`),
 * `src/engine/octa.h` (faces, edges, `F_SOLID`), `src/shared/ents.h` (`struct entity`), `src/fpsgame/game.h`
 * (the `fps` entity types). [../docs/format.md](../docs/format.md) quotes the code around each number.
 */

export const OGZ_MAGIC = "OCTA";
/** `#define MAPVERSION 33` in `src/engine/world.h`. The highest version this reader accepts. */
export const OGZ_MAX_VERSION = 33;
/** The oldest version whose edge encoding this reader converts faithfully (`edgespan2vectorcube` ends at 8). */
export const OGZ_MIN_VERSION = 9;
/** `headersize` is 36 for every version from 12 on; v13 and earlier write something else, so it is read, not trusted. */
export const OGZ_HEADER_SIZE = 36;

export const OCTSAV = Object.freeze({
  children: 0,
  empty: 1,
  solid: 2,
  normal: 3,
  lod: 4,
});

/** Face order of `texture[6]`: `O_LEFT, O_RIGHT, O_BACK, O_FRONT, O_BOTTOM, O_TOP`. */
export const FACE_NAMES = ["-x", "+x", "-y", "+y", "-z", "+z"] as const;
/** `F_SOLID` — all 24 nibbles at 8. */
export const SOLID_EDGE = 0x80;

/** Material bit layout in `octa.h`: volume in bits 0–2, clip in 3–4, flags in 5–7. */
export const MATF_VOLUME_SHIFT = 0;
export const MATF_CLIP_SHIFT = 3;
export const MATF_FLAG_SHIFT = 5;
export const MATF_VOLUME = 7 << MATF_VOLUME_SHIFT;
export const MATF_CLIP = 3 << MATF_CLIP_SHIFT;
export const MATF_FLAG = 7 << MATF_FLAG_SHIFT;

export const MAT_AIR = 0;
export const MAT_WATER = 1;
export const MAT_LAVA = 2;
export const MAT_GLASS = 3;
export const MAT_CLIP = 1 << MATF_CLIP_SHIFT;
export const MAT_NOCLIP = 2 << MATF_CLIP_SHIFT;
export const MAT_GAMECLIP = 3 << MATF_CLIP_SHIFT;
export const MAT_DEATH = 1 << MATF_FLAG_SHIFT;

/** The engine's table for maps older than version 27 (`worldio.cpp`, `loadc`). */
export const OLD_MATERIALS: readonly number[] = [
  MAT_AIR,
  MAT_WATER,
  MAT_CLIP,
  MAT_GLASS | MAT_CLIP,
  MAT_NOCLIP,
  MAT_LAVA | MAT_DEATH,
  MAT_GAMECLIP,
  MAT_DEATH,
];

/** `convertoldmaterial()` — the packed byte of version 27…32 to the 16-bit material of version 33. */
export function convertOldMaterial(material: number): number {
  return (
    ((material & 7) << MATF_VOLUME_SHIFT) |
    (((material >> 3) & 3) << MATF_CLIP_SHIFT) |
    (((material >> 5) & 7) << MATF_FLAG_SHIFT)
  );
}

/** `VSLOT_*` bits of a texture slot's `changed` mask (`src/engine/shader.cpp`). */
export const VSLOT = Object.freeze({
  shparam: 1 << 0,
  scale: 1 << 1,
  rotation: 1 << 2,
  offset: 1 << 3,
  scroll: 1 << 4,
  layer: 1 << 5,
  alpha: 1 << 6,
  color: 1 << 7,
});

export const DEFAULT_SLOT = Object.freeze({
  scale: 1,
  rotation: 0,
  offset: [0, 0] as readonly [number, number],
  scroll: [0, 0] as readonly [number, number],
  layer: 0,
  alpha: [0, 1] as readonly [number, number],
  colorscale: [1, 1, 1] as readonly [number, number, number],
});

/**
 * `TEX_SCALE 8.0f` in `src/engine/world.h`: one texture tile covers eight cube units, which is why a Sauerbraten
 * texture pixel is two world units. The mesh converts world units to tiles with this number.
 */
export const TEX_SCALE = 8;

/** `LM_PACKW`/`LM_PACKH` in `src/engine/lightmap.h`; `LM_ALPHA` doubles a page to rgba. */
export const LM_PACK = 512;
export const LM_ALPHA = 1 << 4;
export const LM_TYPE = 0x0f;
export const LM_BUMPMAP1 = 1;

export const loadWantsGame = (version: number): boolean => version >= 16;
export const hasBlendmapInt = (version: number): boolean => version > 28;
export const hasVarSlots = (version: number): boolean => version >= 30;
export const hasEntitySurfaces = (version: number): boolean => version >= 20;
export const longTextures = (version: number): boolean => version >= 14;
export const oldTextureMru = (version: number): boolean => version < 14;

/** Names of the shared entity types (`src/shared/ents.h`). */
export const SHARED_ENTITY_TYPES = [
  "empty",
  "light",
  "mapmodel",
  "playerstart",
  "envmap",
  "particles",
  "sound",
  "spotlight",
] as const;

/** The `fps` game's own entity types from 8 up (`src/fpsgame/game.h`). Other forks reuse these numbers differently. */
export const FPS_ENTITY_TYPES = [
  "i-shells",
  "i-bullets",
  "i-rockets",
  "i-rounds",
  "i-grenades",
  "i-cartridges",
  "i-health",
  "i-boost",
  "i-greenarmour",
  "i-yellowarmour",
  "i-quad",
  "teleport",
  "teledest",
  "monster",
  "carrot",
  "jumppad",
  "base",
  "respawnpoint",
  "box",
  "barrel",
  "platform",
  "elevator",
  "flag",
] as const;

export function entityTypeName(type: number, game: string): string {
  if (type < SHARED_ENTITY_TYPES.length) return SHARED_ENTITY_TYPES[type];
  if (game === "fps") {
    const name = FPS_ENTITY_TYPES[type - SHARED_ENTITY_TYPES.length];
    if (name) return name;
  }
  return `game-${type}`;
}

/** The light the map itself carries, from `sunlight`, `skylight`, `ambient` and the light entities. */
export interface OgzColour {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const colourFromPacked = (packed: number): OgzColour => ({
  r: ((packed >> 16) & 0xff) / 255,
  g: ((packed >> 8) & 0xff) / 255,
  b: (packed & 0xff) / 255,
});
