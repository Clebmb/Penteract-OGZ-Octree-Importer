/**
 * OGZ10 — the map's own CubeScript, kept whole.
 *
 * A Sauerbraten map carries its behaviour in its config: `packages/<pak>/<map>.cfg`, which the engine runs after the
 * world loads (`load_world` ends with `execfile(cfgname)`). Triggers, doors, platform speeds and sounds live there.
 * The importer keeps every line, translates the trigger types it can name, and lists the rest as untranslated — the
 * script is never rewritten in place.
 */
import { parseConfig, type ConfigCommand, type GameConfigs, type OgzFileSource } from "./configs";

/** `TRIG_LOCKED` … `TRIG_MANY` in `fpsgame/game.h`: the bits a trigger's type is made of. */
export const TRIGGER_BITS: readonly { readonly bit: number; readonly name: string; readonly meaning: string }[] = [
  { bit: 1, name: "TRIG_LOCKED", meaning: "locked until another trigger unlocks it" },
  { bit: 2, name: "TRIG_AUTO_RESET", meaning: "resets by itself after a while" },
  { bit: 4, name: "TRIG_TOGGLE", meaning: "stays on once used" },
  { bit: 8, name: "TRIG_ENDSPOT", meaning: "teleports to a partner entity" },
  { bit: 16, name: "TRIG_DISAPPEAR", meaning: "removes the entity it drives" },
  { bit: 32, name: "TRIG_EXCLUSIVE", meaning: "one entity at a time" },
  { bit: 64, name: "TRIG_STEALTH", meaning: "no sound and no light" },
  { bit: 128, name: "TRIG_COLLIDE", meaning: "needs a collision" },
  { bit: 256, name: "TRIG_NO_ACCESS", meaning: "refused while locked" },
  { bit: 512, name: "TRIG_MANY", meaning: "many entities" },
];

export interface OgzTrigger {
  readonly tag: number;
  readonly type: number;
  readonly bits: readonly string[];
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export interface OgzScriptFile {
  readonly path: string;
  readonly bytes: number;
  readonly text: string;
  readonly commands: number;
}

export interface UntranslatedLine {
  readonly file: string;
  readonly line: number;
  readonly command: string;
  readonly text: string;
  readonly reason: string;
}

export interface OgzScript {
  /** The map's own config, then every `exec` it reaches, in load order. */
  readonly files: readonly OgzScriptFile[];
  readonly commands: number;
  /** Function definitions the script declares, so a panel can list what a map adds. */
  readonly functions: readonly string[];
  readonly triggers: readonly OgzTrigger[];
  readonly execs: readonly string[];
  readonly missingExecs: readonly string[];
  /** Commands the importer keeps but does not translate, with the reason. */
  readonly untranslated: readonly UntranslatedLine[];
  /** True when the map's own config could not be found at all. */
  readonly configMissing: boolean;
}

const PARSED_COMMANDS = new Set(["trigger", "mapmusic", "exec", "alias", "loop", "if"]);

/** The map config path the engine builds: `packages/<pak>/<map>.cfg` from `packages/<pak>/<map>.ogz`. */
export function mapConfigPath(mapPath: string): string | null {
  const clean = mapPath.replace(/\\/g, "/");
  const match = /^packages\/([^/]+)\/([^/]+)\.ogz$/i.exec(clean);
  if (match) return `packages/${match[1]}/${match[2]}.cfg`;
  const plain = /^(?:packages\/)?([^/]+)\.ogz$/i.exec(clean);
  if (plain) return `packages/base/${plain[1]}.cfg`;
  return null;
}

export function collectScripts(
  fs: OgzFileSource | null,
  maps: { readonly mapPath: string | null },
  configs: GameConfigs | null,
): OgzScript {
  const files: OgzScriptFile[] = [];
  const execs: string[] = [];
  const missingExecs: string[] = [];
  const untranslated: UntranslatedLine[] = [];
  const triggers: OgzTrigger[] = [];
  const functions: string[] = [];
  let commands = 0;
  let configMissing = true;

  const decode = (bytes: Uint8Array): string => {
    let out = "";
    for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
    return out;
  };

  const configPath = maps.mapPath ? mapConfigPath(maps.mapPath) : null;
  const queue: string[] = [];
  if (configPath) queue.push(configPath);

  const seen = new Set<string>();
  while (queue.length > 0 && files.length < 32) {
    const path = (queue.shift() as string).replace(/^\.?\//, "");
    if (seen.has(path)) continue;
    seen.add(path);
    if (!fs || !fs.has(path)) {
      if (configPath && path === configPath) configMissing = true;
      else missingExecs.push(path);
      continue;
    }
    const bytes = fs.read(path);
    if (!bytes) continue;
    configMissing = false;
    const text = decode(bytes);
    const parsed = parseConfig(text, path);
    files.push(Object.freeze({ path, bytes: bytes.byteLength, text, commands: parsed.length }));
    commands += parsed.length;
    for (const command of parsed) {
      if (command.command === "exec" && command.args[0]) {
        execs.push(command.args[0]);
        queue.push(command.args[0]);
      }
      if (command.command === "alias") functions.push(command.args[0] ?? "(unnamed)");
      if (command.command === "trigger") {
        const tag = Number(command.args[0]);
        // `trigger <tag> <type> [id]`. CubeScript evaluates the type, so `trigger 3 2 + 16` is type 18: when a `+` is
        // there, the number tokens after the tag are summed; otherwise the third argument is the trigger id, not a type.
        const typeArgs = command.args.slice(1);
        const numbers = typeArgs.map((argument) => Number(argument)).filter((value) => Number.isFinite(value));
        const type = typeArgs.includes("+")
          ? numbers.reduce((total, value) => total + value, 0)
          : Number(typeArgs[0] ?? 0);
        if (Number.isFinite(tag) && Number.isFinite(type)) {
          triggers.push(
            Object.freeze({
              tag,
              type,
              bits: TRIGGER_BITS.filter((entry) => (type & entry.bit) !== 0).map((entry) => entry.name),
              file: path,
              line: command.line,
              text: command.text.trim(),
            }),
          );
        } else {
          untranslated.push({
            file: path,
            line: command.line,
            command: "trigger",
            text: command.text.trim(),
            reason: "A trigger line needs a tag and a type.",
          });
        }
        continue;
      }
      if (!PARSED_COMMANDS.has(command.command) && !command.command.startsWith("//")) {
        untranslated.push({
          file: path,
          line: command.line,
          command: command.command,
          text: command.text.trim(),
          reason: "Kept as map script; Penteract has no direct form for this command.",
        });
      }
    }
  }

  // Configs the game reads for every map are not the map's own script, so they are not listed as untranslated.
  void configs;

  return Object.freeze({
    files: Object.freeze(files),
    commands,
    functions: Object.freeze(Array.from(new Set(functions)).sort()),
    triggers: Object.freeze(triggers),
    execs: Object.freeze(execs),
    missingExecs: Object.freeze(missingExecs),
    untranslated: Object.freeze(untranslated),
    configMissing,
  });
}

/** One sentence for a trigger, for a panel row. */
export function describeTrigger(trigger: OgzTrigger): string {
  const meaning = TRIGGER_BITS.filter((entry) => (trigger.type & entry.bit) !== 0).map((entry) => entry.meaning);
  return meaning.length > 0 ? `Tag ${trigger.tag}: ${meaning.join(", ")}.` : `Tag ${trigger.tag}: type ${trigger.type}.`;
}

export type { ConfigCommand };
