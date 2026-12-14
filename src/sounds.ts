/**
 * OGZ09 — sounds and music, resolved to files.
 *
 * A sound entity names an index. `mapsound "<path>" [loop] [minrad] [maxrad]` lines in the game's configs build that
 * table, in the order the engine loads them. `mapmusic` is a variable holding one path. Anything not found is listed
 * with the full path it was asked for.
 */
import type { GameConfigs, OgzFileSource } from "./configs";
import type { OgzEntity } from "./entities";
import { varText, type OgzVar } from "./vars";

export interface SoundEntry {
  readonly index: number;
  readonly path: string;
  readonly loop: boolean;
  readonly minRadius: number;
  readonly maxRadius: number;
  readonly file: string;
  readonly line: number;
}

export interface SoundTable {
  readonly entries: readonly SoundEntry[];
  readonly sources: readonly string[];
  readonly refused: readonly { readonly file: string; readonly line: number; readonly text: string; readonly reason: string }[];
}

export function soundTableFrom(configs: GameConfigs): SoundTable {
  const entries: SoundEntry[] = [];
  const sources: string[] = [];
  const refused: { file: string; line: number; text: string; reason: string }[] = [];
  for (const command of configs.commands) {
    if (command.command !== "mapsound") continue;
    if (!sources.includes(command.file)) sources.push(command.file);
    const path = command.args[0];
    if (!path) {
      refused.push({ file: command.file, line: command.line, text: command.text.trim(), reason: "A mapsound line needs a path." });
      continue;
    }
    const loop = command.args[1] === "1" || command.args[1] === "true";
    const minRadius = Number(command.args[2] ?? 0) || 0;
    const maxRadius = Number(command.args[3] ?? 0) || 0;
    entries.push(
      Object.freeze({
        index: entries.length,
        path: path.replace(/^\.?\//, ""),
        loop,
        minRadius,
        maxRadius,
        file: command.file,
        line: command.line,
      }),
    );
  }
  return Object.freeze({ entries: Object.freeze(entries), sources: Object.freeze(sources), refused: Object.freeze(refused) });
}

const SOUND_PREFIXES = ["", "packages/", "sounds/", "packages/sounds/"];

function findSound(fs: OgzFileSource, path: string): string | null {
  const clean = path.replace(/\\/g, "/").replace(/^\.?\//, "");
  for (const prefix of SOUND_PREFIXES) {
    const candidate = `${prefix}${clean}`;
    if (fs.has(candidate)) return candidate;
  }
  const stem = clean.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
  return fs.list().find((candidate) => candidate.toLowerCase().startsWith(stem)) ?? null;
}

export interface ResolvedSound {
  readonly index: number;
  readonly path: string;
  readonly file: string | null;
  readonly loop: boolean;
  readonly radius: number;
}

export interface SoundResolution {
  readonly sounds: readonly ResolvedSound[];
  readonly missing: readonly { readonly index: number; readonly wanted: string; readonly searched: readonly string[] }[];
  readonly music: { readonly path: string | null; readonly file: string | null; readonly found: boolean } | null;
}

export function resolveSounds(
  table: SoundTable,
  fs: OgzFileSource,
  entities: readonly OgzEntity[],
  vars: readonly OgzVar[],
): SoundResolution {
  const used = new Set(entities.filter((entity) => entity.type === 6).map((entity) => entity.attr1));
  const sounds: ResolvedSound[] = [];
  const missing: { index: number; wanted: string; searched: string[] }[] = [];
  const indexes = used.size > 0 ? Array.from(used).sort((a, b) => a - b) : table.entries.map((entry) => entry.index);
  for (const index of indexes) {
    const entry = table.entries[index];
    if (!entry) {
      missing.push({ index, wanted: `sound ${index} (no mapsound line names it)`, searched: table.sources.slice(0, 8) });
      continue;
    }
    const file = findSound(fs, entry.path);
    if (!file) missing.push({ index, wanted: entry.path, searched: SOUND_PREFIXES.map((prefix) => `${prefix}${entry.path}`) });
    sounds.push(
      Object.freeze({
        index,
        path: entry.path,
        file,
        loop: entry.loop,
        radius: entry.maxRadius,
      }),
    );
  }

  const musicPath = varText(vars, "mapmusic");
  const music = musicPath
    ? Object.freeze({ path: musicPath, file: findSound(fs, musicPath), found: findSound(fs, musicPath) !== null })
    : null;

  return Object.freeze({ sounds: Object.freeze(sounds), missing: Object.freeze(missing), music });
}
