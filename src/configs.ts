/**
 * OGZ05 — the game's own configs, which are the only place a map's numbers become names.
 *
 * Cube 2 configs are CubeScript: one command per line, arguments separated by spaces, quoted paths, `//` and `#`
 * comments. A map file holds texture indices, a mapmodel index and a sound index; `texture`, `mapmodel`, `mapsound`
 * and `mapmusic` lines turn those into paths. Every line the importer reads is kept, so the report can name the file
 * and line a name came from.
 */
import { OgzError } from "./errors";

/** A read-only view of a game folder, supplied by the host (a directory picker, or memory in the tests). */
export interface OgzFileSource {
  /** Paths relative to the folder, with `/` separators. */
  list(prefix?: string): readonly string[];
  read(path: string): Uint8Array | null;
  has(path: string): boolean;
}

export interface ConfigCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly file: string;
  readonly line: number;
  /** The line as written, so a script can be shown unchanged. */
  readonly text: string;
}

const isSpace = (char: string): boolean => char === " " || char === "\t" || char === "\r";

/** Split one CubeScript line into a command and its arguments, honouring quotes and comments. */
export function splitConfigLine(line: string): { command: string; args: string[] } | null {
  const args: string[] = [];
  let current = "";
  let quote = "";
  let started = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = "";
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }
    if (char === "/" && line[i + 1] === "/") break;
    if (char === "#") break;
    if (isSpace(char)) {
      if (started || current.length > 0) {
        args.push(current);
        current = "";
        started = false;
      }
      continue;
    }
    current += char;
    started = true;
  }
  if (started || current.length > 0) args.push(current);
  if (args.length === 0) return null;
  return { command: args[0].toLowerCase(), args: args.slice(1) };
}

export function parseConfig(text: string, file: string): ConfigCommand[] {
  const out: ConfigCommand[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const parsed = splitConfigLine(lines[i]);
    if (!parsed) continue;
    out.push(Object.freeze({ command: parsed.command, args: Object.freeze(parsed.args), file, line: i + 1, text: lines[i] }));
  }
  return out;
}

export interface ConfigFile {
  readonly path: string;
  readonly bytes: number;
  readonly commands: readonly ConfigCommand[];
}

export interface GameConfigs {
  readonly files: readonly ConfigFile[];
  readonly commands: readonly ConfigCommand[];
  /** `exec` targets that were not found in the folder, by the path the config named. */
  readonly missingExecs: readonly string[];
  /** Files skipped by the size or count caps, named so nothing is silently ignored. */
  readonly skipped: readonly string[];
}

export interface ConfigOptions {
  /** Only these prefixes are read. The default is the two the engine reads first, then `packages/`. */
  readonly prefixes?: readonly string[];
  readonly maxFiles?: number;
  readonly maxBytes?: number;
  readonly maxDepth?: number;
}

const decode = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
};

/** The configs a map needs: the game's defaults, then the map's own folder. */
export function readGameConfigs(fs: OgzFileSource, options: ConfigOptions = {}): GameConfigs {
  const prefixes = options.prefixes ?? ["data/", "packages/", "textures/", "scripts/"];
  const maxFiles = options.maxFiles ?? 512;
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const maxDepth = options.maxDepth ?? 3;

  const wanted = fs
    .list()
    .filter((path) => path.toLowerCase().endsWith(".cfg"))
    .filter((path) => prefixes.some((prefix) => path.toLowerCase().startsWith(prefix.toLowerCase())))
    .sort();

  const files: ConfigFile[] = [];
  const missingExecs: string[] = [];
  const skipped: string[] = [];
  let bytes = 0;

  for (const path of wanted) {
    if (files.length >= maxFiles) {
      skipped.push(`${path} (more than ${maxFiles} configs)`);
      continue;
    }
    const data = fs.read(path);
    if (!data) continue;
    if (bytes + data.byteLength > maxBytes) {
      skipped.push(`${path} (more than ${Math.round(maxBytes / 1024)} KB of configs)`);
      continue;
    }
    bytes += data.byteLength;
    files.push(Object.freeze({ path, bytes: data.byteLength, commands: Object.freeze(parseConfig(decode(data), path)) }));
  }

  const commands = files.flatMap((file) => file.commands);

  // `exec` pulls another config in; the engine resolves it from the game root. Follow it so a texture table split
  // across files is still complete, but never loop.
  const seen = new Set(files.map((file) => file.path));
  const queue = commands.filter((command) => command.command === "exec" && command.args[0]).map((command) => command.args[0]);
  let depth = 0;
  while (queue.length > 0 && depth < maxDepth) {
    depth += 1;
    const next = queue.shift() as string;
    const path = next.replace(/^"|"$/g, "").replace(/^\.\//, "");
    if (seen.has(path)) continue;
    seen.add(path);
    if (!fs.has(path)) {
      missingExecs.push(path);
      continue;
    }
    const data = fs.read(path);
    if (!data) continue;
    const parsed = parseConfig(decode(data), path);
    files.push(Object.freeze({ path, bytes: data.byteLength, commands: Object.freeze(parsed) }));
    for (const command of parsed) if (command.command === "exec" && command.args[0]) queue.push(command.args[0]);
  }

  return Object.freeze({
    files: Object.freeze(files),
    commands: Object.freeze(files.flatMap((file) => file.commands)),
    missingExecs: Object.freeze(missingExecs),
    skipped: Object.freeze(skipped),
  });
}

/** A folder in memory: the tests build one, and the host can wrap a directory picker in one. */
export function memoryFileSource(files: Readonly<Record<string, string | Uint8Array>>): OgzFileSource {
  const store = new Map<string, Uint8Array>();
  for (const [path, value] of Object.entries(files)) {
    store.set(path.replace(/\\/g, "/"), typeof value === "string" ? new TextEncoder().encode(value) : value);
  }
  return {
    list(prefix?: string): readonly string[] {
      const paths = Array.from(store.keys()).sort();
      return prefix ? paths.filter((path) => path.startsWith(prefix)) : paths;
    },
    read(path: string): Uint8Array | null {
      return store.get(path.replace(/\\/g, "/")) ?? null;
    },
    has(path: string): boolean {
      return store.has(path.replace(/\\/g, "/"));
    },
  };
}

export function refuseTooLarge(path: string, bytes: number, limit: number): never {
  throw new OgzError("too-big", `${path} is ${bytes} bytes; this importer reads at most ${limit}.`);
}
