/**
 * OGZ05 — texture indices become files.
 *
 * A map names textures by number. The game's configs hold `texture <id> "<path>"` lines; a path is relative to the
 * game folder, and a texture that is not there is reported by its full path instead of being drawn as a flat colour.
 * Indices a config never named are reported by number, with the configs read, so the person can see what is missing.
 */
import type { GameConfigs } from "./configs";
import type { OgzFileSource } from "./configs";

export interface TextureEntry {
  readonly id: number;
  readonly path: string;
  readonly file: string;
  readonly line: number;
}

export interface TextureTable {
  readonly entries: ReadonlyMap<number, TextureEntry>;
  /** Config files the table came from, so the report can name them. */
  readonly sources: readonly string[];
  /** `texture` lines that make no sense, kept so nothing is skipped without a word. */
  readonly refused: readonly { readonly file: string; readonly line: number; readonly text: string; readonly reason: string }[];
}

export interface ResolvedTexture {
  readonly id: number;
  readonly path: string | null;
  readonly name: string;
  readonly found: boolean;
  readonly file: string | null;
}

/** `DEFAULT_SKY = 0` and `DEFAULT_GEOM = 1` in `world.h`: the two textures every map has without a config. */
export const BUILTIN_TEXTURES: Readonly<Record<number, string>> = Object.freeze({
  0: "sky",
  1: "default geometry",
});

export function textureTableFrom(configs: GameConfigs): TextureTable {
  const entries = new Map<number, TextureEntry>();
  const sources: string[] = [];
  const refused: { file: string; line: number; text: string; reason: string }[] = [];
  for (const command of configs.commands) {
    if (command.command !== "texture") continue;
    if (!sources.includes(command.file)) sources.push(command.file);
    const id = Number(command.args[0]);
    const path = command.args[1];
    if (!Number.isInteger(id) || id < 0 || id > 65535 || !path) {
      refused.push({ file: command.file, line: command.line, text: command.text.trim(), reason: "A texture line needs an index and a path." });
      continue;
    }
    // Later configs win, which is how the engine's own later `texture` line overrides an earlier one.
    entries.set(id, Object.freeze({ id, path: path.replace(/\\/g, "/"), file: command.file, line: command.line }));
  }
  return Object.freeze({ entries, sources: Object.freeze(sources), refused: Object.freeze(refused) });
}

/** Where a texture path may live: the game folder first, then the usual package folders. */
const CANDIDATE_PREFIXES = ["", "packages/", "textures/", "packages/textures/", "data/"];

function findTextureFile(fs: OgzFileSource, path: string): string | null {
  const clean = path.replace(/^\.?\//, "");
  for (const prefix of CANDIDATE_PREFIXES) {
    const candidate = `${prefix}${clean}`;
    if (fs.has(candidate)) return candidate;
  }
  // Extensions vary between games (jpg/png/tga/dds); the name matters more than the container.
  const stem = clean.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
  const match = fs
    .list()
    .find((candidate) => candidate.toLowerCase() === `${stem}.png` || candidate.toLowerCase() === `${stem}.jpg`);
  return match ?? null;
}

export interface TextureResolution {
  readonly textures: readonly ResolvedTexture[];
  /** Every texture the mesh uses that the folder could not supply, with the path it asked for. */
  readonly missing: readonly { readonly id: number; readonly wanted: string; readonly searched: readonly string[] }[];
  readonly found: number;
  readonly configsRead: readonly string[];
}

export function resolveTextures(
  table: TextureTable,
  fs: OgzFileSource,
  ids: readonly number[],
): TextureResolution {
  const textures: ResolvedTexture[] = [];
  const missing: { id: number; wanted: string; searched: string[] }[] = [];
  for (const id of ids) {
    const builtin = BUILTIN_TEXTURES[id];
    const entry = table.entries.get(id);
    if (builtin && !entry) {
      textures.push(Object.freeze({ id, path: null, name: builtin, found: true, file: null }));
      continue;
    }
    if (!entry) {
      missing.push({ id, wanted: `${id} (no config names it)`, searched: table.sources.slice(0, 8) });
      textures.push(Object.freeze({ id, path: null, name: `Texture ${id}`, found: false, file: null }));
      continue;
    }
    const file = findTextureFile(fs, entry.path);
    if (!file) {
      missing.push({ id, wanted: entry.path, searched: CANDIDATE_PREFIXES.map((prefix) => `${prefix}${entry.path}`) });
      textures.push(Object.freeze({ id, path: entry.path, name: entry.path, found: false, file: null }));
      continue;
    }
    textures.push(Object.freeze({ id, path: entry.path, name: entry.path, found: true, file }));
  }
  return Object.freeze({
    textures: Object.freeze(textures),
    missing: Object.freeze(missing),
    found: textures.filter((texture) => texture.found).length,
    configsRead: table.sources,
  });
}

/** The name a report shows for a texture index, once the table has had its say. */
export function textureName(
  table: TextureTable,
  id: number,
): { name: string; path: string | null } {
  const entry = table.entries.get(id);
  if (entry) return { name: entry.path, path: entry.path };
  if (BUILTIN_TEXTURES[id]) return { name: BUILTIN_TEXTURES[id], path: null };
  return { name: `Texture ${id}`, path: null };
}
