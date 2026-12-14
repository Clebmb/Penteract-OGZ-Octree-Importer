/**
 * OGZ02 — variables, then the game name and its extras.
 *
 * The map's own settings (`skybox`, `sunlight`, `fog`, `maptitle`, `mapmusic`, `ambient` …) live here. A name the
 * importer does not know is still read and kept: nothing in this section is dropped.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import { loadWantsGame } from "./format";

export type OgzVarType = "int" | "float" | "string";

export interface OgzVar {
  readonly name: string;
  readonly type: OgzVarType;
  readonly value: number | string;
}

const TYPE_NAMES: Readonly<Record<number, OgzVarType>> = { 0: "int", 1: "float", 2: "string" };

export function readVars(f: ByteReader, count: number): OgzVar[] {
  const vars: OgzVar[] = [];
  for (let i = 0; i < count; i += 1) {
    const at = f.offset;
    const type = f.u8("a variable type");
    const nameLength = f.u16("a variable name length");
    const name = f.text(nameLength, "a variable name");
    const kind = TYPE_NAMES[type];
    if (!kind)
      throw new OgzError("bad-var", `Variable "${name}" has type ${type}, and only 0, 1 and 2 exist.`, at);
    if (kind === "int") vars.push(Object.freeze({ name, type: kind, value: f.i32(name) }));
    else if (kind === "float") vars.push(Object.freeze({ name, type: kind, value: f.f32(name) }));
    else vars.push(Object.freeze({ name, type: kind, value: f.shortText(name) }));
  }
  return vars;
}

export interface OgzGameIdentity {
  /** `fps` for Sauerbraten, `sandbox` for Platinum Arts Sandbox, whatever a fork writes otherwise. */
  readonly game: string;
  /** `entities::extraentinfosize()`: extra bytes after each entity record. 0 for `fps`. */
  readonly entityExtraBytes: number;
  /** The game's own header data. Kept as bytes and measured; no game's format is invented here. */
  readonly extras: Uint8Array;
  readonly extrasRead: boolean;
}

/**
 * `if(hdr.version>=16) { len = getchar(); read(gametype, len+1); eif = u16; extrasize = u16; read(extras) }`
 * The `len+1` is the engine's own off-by-one: the name is written with its NUL and read back with it.
 */
export function readGameIdentity(f: ByteReader, version: number): OgzGameIdentity {
  if (!loadWantsGame(version))
    return Object.freeze({ game: "cube", entityExtraBytes: 0, extras: new Uint8Array(0), extrasRead: false });

  const at = f.offset;
  const length = f.u8("the game name length");
  if (length > 63)
    throw new OgzError("bad-header", `The game name is ${length} bytes, and the engine allows 64.`, at);
  const raw = f.text(length, "the game name");
  f.skip(1, "the game name terminator");
  const entityExtraBytes = f.u16("the entity extra size");
  const extrasLength = f.u16("the extras length");
  const extras = f.bytes(extrasLength, "the game extras");
  const game = raw.replace(/\0.*$/s, "");
  if (entityExtraBytes > 4096)
    throw new OgzError(
      "bad-header",
      `The map's game says each entity carries ${entityExtraBytes} extra bytes, which no game does.`,
      at,
    );
  return Object.freeze({ game, entityExtraBytes, extras, extrasRead: true });
}

export function readTextureMru(f: ByteReader, version: number): number[] {
  if (version < 14) {
    const old = f.bytes(256, "the old texture list");
    return Array.from(old);
  }
  const count = f.u16("the texture list length");
  if (count > 4096) throw new OgzError("bad-header", `The texture list claims ${count} entries.`, f.offset - 2);
  const ids: number[] = [];
  for (let i = 0; i < count; i += 1) ids.push(f.u16("a texture id"));
  return ids;
}

/** The variables the importer acts on, plus every one it kept but did not use. */
export function varValue(vars: readonly OgzVar[], name: string): number | string | undefined {
  for (let i = vars.length - 1; i >= 0; i -= 1) if (vars[i].name === name) return vars[i].value;
  return undefined;
}

export function varNumber(vars: readonly OgzVar[], name: string): number | undefined {
  const value = varValue(vars, name);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function varText(vars: readonly OgzVar[], name: string): string | undefined {
  const value = varValue(vars, name);
  return value === undefined ? undefined : String(value);
}
