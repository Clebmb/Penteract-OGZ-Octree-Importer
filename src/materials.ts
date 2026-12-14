/**
 * OGZ04 — the material bits and the face's texture, as a Penteract surface.
 *
 * A cube's `material` is a 16-bit value (one byte before version 33): the volume in bits 0–2, the clip in 3–4 and flags
 * in 5–7 (`octa.h`). The importer keeps the raw value, names every part it understands, and lists every part it does
 * not, so a fork's material is visible rather than silently drawn as plain stone.
 */
import { MATF_CLIP_SHIFT, MATF_FLAG_SHIFT, MATF_VOLUME, MAT_AIR } from "./format";

export type VolumeName = "air" | "water" | "lava" | "glass" | "unknown";
export type ClipName = "none" | "clip" | "noclip" | "gameclip";

export interface DecodedMaterial {
  readonly raw: number;
  readonly volume: VolumeName;
  /** The volume number as stored, so an unknown one can be named by its number in the report. */
  readonly volumeBits: number;
  readonly clip: ClipName;
  readonly deadly: boolean;
  /** Bits the engine sets for alpha, pulse and glow; kept and reported, not guessed at. */
  readonly otherFlags: number;
}

export function decodeMaterial(material: number): DecodedMaterial {
  const volumeBits = material & MATF_VOLUME;
  const volume: VolumeName =
    volumeBits === 0 ? "air" : volumeBits === 1 ? "water" : volumeBits === 2 ? "lava" : volumeBits === 3 ? "glass" : "unknown";
  const clipBits = (material >> MATF_CLIP_SHIFT) & 3;
  const clip: ClipName = clipBits === 0 ? "none" : clipBits === 1 ? "clip" : clipBits === 2 ? "noclip" : "gameclip";
  const flags = (material >> MATF_FLAG_SHIFT) & 7;
  return Object.freeze({
    raw: material,
    volume,
    volumeBits,
    clip,
    deadly: (flags & 1) !== 0,
    otherFlags: flags & ~1,
  });
}

export interface SurfaceMaterial {
  /** A stable key: the texture's own key when it resolved, otherwise the texture index. */
  readonly key: string;
  readonly name: string;
  readonly colour: readonly [number, number, number];
  readonly opacity: number;
  readonly liquid: boolean;
  readonly emissive: number;
  /** True for clip, noclip and gameclip: drawn, but not solid under foot. */
  readonly passable: boolean;
  readonly deadly: boolean;
  readonly texture: number;
  readonly kind: "solid" | "volume";
}

const WATER = [0.16, 0.42, 0.62] as const;
const LAVA = [0.92, 0.32, 0.08] as const;
const GLASS = [0.68, 0.82, 0.88] as const;
const UNKNOWN_VOLUME = [0.78, 0.24, 0.72] as const;
const STONE = [0.6, 0.6, 0.58] as const;

/**
 * The material a face is drawn with. A texture that resolved supplies the key and the name; the volume supplies the
 * look, because a water face is water whatever the wall behind it is painted with.
 */
export function surfaceMaterial(options: {
  readonly texture: number;
  readonly material: number;
  readonly kind: "solid" | "volume";
  readonly textureKey?: string;
  readonly textureName?: string;
}): SurfaceMaterial {
  const decoded = decodeMaterial(options.material);
  const textureKey = options.textureKey ?? `ogz:texture/${options.texture}`;
  const name = options.textureName ?? `Texture ${options.texture}`;
  const base = {
    texture: options.texture,
    kind: options.kind,
    passable: decoded.clip !== "none",
    deadly: decoded.deadly,
  } as const;

  if (decoded.volume === "water") {
    return Object.freeze({ ...base, key: `${textureKey}#water`, name: `${name} (water)`, colour: WATER, opacity: 0.62, liquid: true, emissive: 0 });
  }
  if (decoded.volume === "lava") {
    return Object.freeze({ ...base, key: `${textureKey}#lava`, name: `${name} (lava)`, colour: LAVA, opacity: 1, liquid: true, emissive: 0.6 });
  }
  if (decoded.volume === "glass") {
    return Object.freeze({ ...base, key: `${textureKey}#glass`, name: `${name} (glass)`, colour: GLASS, opacity: 0.28, liquid: false, emissive: 0 });
  }
  if (decoded.volume === "unknown") {
    return Object.freeze({
      ...base,
      key: `${textureKey}#volume-${decoded.volumeBits}`,
      name: `${name} (material ${decoded.volumeBits})`,
      colour: UNKNOWN_VOLUME,
      opacity: 1,
      liquid: false,
      emissive: 0,
    });
  }
  return Object.freeze({ ...base, key: textureKey, name, colour: STONE, opacity: 1, liquid: false, emissive: 0 });
}

/** The volume a face belongs to, for a chunk's draw order: opaque geometry, then transparent volumes. */
export function surfaceOrder(material: SurfaceMaterial): number {
  return material.kind === "volume" ? 10 + (material.opacity < 1 ? 1 : 0) : 0;
}

/** Every distinct material a map produced, with how many faces use it, for the report and the library. */
export interface MaterialSummary {
  readonly key: string;
  readonly name: string;
  readonly faces: number;
  readonly opacity: number;
  readonly liquid: boolean;
  readonly passable: boolean;
  readonly deadly: boolean;
  readonly texture: number;
}

export function summariseMaterials(
  groups: readonly { readonly texture: number; readonly material: number; readonly count: number }[],
  names: ReadonlyMap<number, string> = new Map(),
): MaterialSummary[] {
  const totals = new Map<string, MaterialSummary>();
  for (const group of groups) {
    if (group.material === MAT_AIR && group.count === 0) continue;
    const surface = surfaceMaterial({
      texture: group.texture,
      material: group.material,
      kind: group.material === MAT_AIR ? "solid" : "volume",
      textureName: names.get(group.texture),
    });
    const existing = totals.get(surface.key);
    totals.set(
      surface.key,
      Object.freeze({
        key: surface.key,
        name: surface.name,
        faces: (existing?.faces ?? 0) + group.count / 3,
        opacity: surface.opacity,
        liquid: surface.liquid,
        passable: surface.passable,
        deadly: surface.deadly,
        texture: group.texture,
      }),
    );
  }
  return Array.from(totals.values()).sort((a, b) => b.faces - a.faces || a.key.localeCompare(b.key));
}
