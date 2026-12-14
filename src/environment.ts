/**
 * OGZ06 — sky, fog and light from the map's own variables.
 *
 * The engine reads these from the map header (version ≤ 28) or the variable table (version ≥ 29):
 * `skybox`, `cloudlayer`, `cloudlayercolor`, `fog`, `fogcolour`, `sunlight`, `sunlightcolor`, `skylight`, `ambient`,
 * `watercolour`, `lavacolour`, `waterfallcolour`. Colours are packed as `0xRRGGBB` ints.
 *
 * The map's baked lightmaps are measured and skipped (a page is 512 × 512 pixels), so the report says the map's baked
 * light is not applied rather than inventing one.
 */
import type { OgzFileSource } from "./configs";
import type { OgzColour } from "./format";
import { colourFromPacked } from "./format";
import type { OgzEntity } from "./entities";
import { isLight, lightOf } from "./entities";
import type { OgzHeader } from "./header";
import { varNumber, varText, type OgzVar } from "./vars";

export interface OgzFog {
  readonly enabled: boolean;
  readonly colour: OgzColour;
  readonly distance: number;
}

export interface OgzSky {
  readonly name: string | null;
  readonly cloudLayer: number;
  readonly cloudColour: OgzColour | null;
  readonly files: readonly { readonly side: string; readonly path: string }[];
  readonly missing: readonly string[];
}

export interface OgzLight {
  readonly ambient: OgzColour;
  readonly sky: OgzColour;
  readonly sunlight: number | null;
  readonly sunlightColour: OgzColour | null;
  readonly lights: readonly { readonly x: number; readonly y: number; readonly z: number; readonly radius: number; readonly intensity: number; readonly colour: OgzColour }[];
}

export interface OgzEnvironment {
  readonly fog: OgzFog;
  readonly sky: OgzSky;
  readonly light: OgzLight;
  readonly waterColour: OgzColour;
  readonly lavaColour: OgzColour;
  readonly waterfallColour: OgzColour;
  /** The map's baked light: how many pages it carries, and that they are not applied. */
  readonly bakedLight: { readonly pages: number; readonly applied: false };
  /** Variables the importer does not act on, kept by name so nothing is lost. */
  readonly otherVars: readonly string[];
}

const SIDES = ["ft", "bk", "lf", "rt", "up", "dn"] as const;

/** The six faces of a skybox, by the names Cube 2 games use. A missing side is listed, not filled in. */
export function resolveSkybox(fs: OgzFileSource, name: string): { files: { side: string; path: string }[]; missing: string[] } {
  const clean = name.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const files: { side: string; path: string }[] = [];
  const missing: string[] = [];
  const listed = fs.list();
  for (const side of SIDES) {
    const candidates = [
      `skyboxes/${clean}/${side}.png`,
      `skyboxes/${clean}/${side}.jpg`,
      `packages/skyboxes/${clean}/${side}.png`,
      `packages/skyboxes/${clean}/${side}.jpg`,
      `textures/${clean}/${side}.png`,
      `textures/${clean}/${side}.jpg`,
      `textures/${clean}_${side}.png`,
      `textures/${clean}_${side}.jpg`,
    ];
    const found = candidates.find((candidate) => fs.has(candidate));
    const loose = found ? null : listed.find((path) => path.toLowerCase().endsWith(`/${clean.split("/").pop()}_${side}.jpg`));
    if (found) files.push({ side, path: found });
    else if (loose) files.push({ side, path: loose });
    else missing.push(`${clean}/${side}`);
  }
  return { files, missing };
}

const KNOWN = new Set([
  "maptitle",
  "mapmusic",
  "skybox",
  "cloudlayer",
  "cloudlayercolor",
  "fog",
  "fogcolour",
  "sunlight",
  "sunlightcolor",
  "skylight",
  "ambient",
  "watercolour",
  "lavacolour",
  "waterfallcolour",
  "lightprecision",
  "lighterror",
  "lightlod",
  "lerpangle",
  "lerpsubdiv",
  "lerpsubdivsize",
  "blurskylight",
  "spinsky",
  "yawsky",
  "skytexture",
  "shadowmapangle",
  "fullbright",
  "airaccel",
  "gravity",
  "void",
  "voidcolour",
  "voidweight",
]);

const colourOf = (vars: readonly OgzVar[], name: string, header: OgzHeader): OgzColour => {
  const packed = varNumber(vars, name);
  if (packed !== undefined) return colourFromPacked(packed);
  const compat = header.compatibility;
  if (!compat) return { r: 0, g: 0, b: 0 };
  if (name === "ambient") {
    const value = compat.ambient / 255;
    return { r: value, g: value, b: value };
  }
  if (name === "skylight") return colourFromPacked(compat.skyLight);
  if (name === "watercolour") return colourFromPacked(compat.waterColour);
  if (name === "lavacolour") return colourFromPacked(compat.lavaColour);
  if (name === "waterfallcolour") return colourFromPacked(compat.waterfallColour);
  return { r: 0, g: 0, b: 0 };
};

export function readEnvironment(
  header: OgzHeader,
  vars: readonly OgzVar[],
  entities: readonly OgzEntity[],
  fs: OgzFileSource | null,
): OgzEnvironment {
  const fogColour = colourOf(vars, "fogcolour", header);
  const fogDistance = varNumber(vars, "fog") ?? 0;
  const fog: OgzFog = Object.freeze({
    enabled: fogDistance > 0,
    colour: fogColour,
    distance: fogDistance,
  });

  const skyboxName = varText(vars, "skybox") ?? (header.compatibility ? "" : "");
  const skyResolved = skyboxName && fs ? resolveSkybox(fs, skyboxName) : { files: [], missing: [] };
  const cloudColourRaw = varNumber(vars, "cloudlayercolor");
  const sky: OgzSky = Object.freeze({
    name: skyboxName && skyboxName.length > 0 ? skyboxName : null,
    cloudLayer: varNumber(vars, "cloudlayer") ?? 0,
    cloudColour: cloudColourRaw === undefined ? null : colourFromPacked(cloudColourRaw),
    files: Object.freeze(skyResolved.files),
    missing: Object.freeze(skyResolved.missing),
  });

  const lights = entities.filter(isLight).map((entity) => {
    const light = lightOf(entity);
    return Object.freeze({
      x: light.x,
      y: light.y,
      z: light.z,
      radius: light.radius,
      intensity: light.intensity,
      colour: colourFromPacked(light.colour),
    });
  });

  const sunlight = varNumber(vars, "sunlight");
  const sunlightColourRaw = varNumber(vars, "sunlightcolor");

  return Object.freeze({
    fog,
    sky,
    light: Object.freeze({
      ambient: colourOf(vars, "ambient", header),
      sky: colourOf(vars, "skylight", header),
      sunlight: sunlight ?? null,
      sunlightColour: sunlightColourRaw === undefined ? null : colourFromPacked(sunlightColourRaw),
      lights: Object.freeze(lights),
    }),
    waterColour: colourOf(vars, "watercolour", header),
    lavaColour: colourOf(vars, "lavacolour", header),
    waterfallColour: colourOf(vars, "waterfallcolour", header),
    bakedLight: Object.freeze({ pages: header.lightmaps, applied: false as const }),
    otherVars: Object.freeze(vars.map((variable) => variable.name).filter((name) => !KNOWN.has(name))),
  });
}
