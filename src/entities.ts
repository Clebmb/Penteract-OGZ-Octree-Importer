/**
 * OGZ02/OGZ07 — entities: fixed 24-byte records, not strings.
 *
 * `worldio.cpp` reads `sizeof(entity)` per entity, then `eif` bytes of game data. `struct entity` is
 * `{ vec o; short attr1..attr5; uchar type, reserved; }` — 12 + 10 + 2 bytes. [docs/format.md](../docs/format.md)
 * records why the roadmap's "length + string" description is the Cube 1 layout and not this one.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import { entityTypeName } from "./format";

export interface OgzEntity {
  /** Position in the map's entity table, kept so a reimport can replace one entity and not the rest. */
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly attr1: number;
  readonly attr2: number;
  readonly attr3: number;
  readonly attr4: number;
  readonly attr5: number;
  readonly type: number;
  readonly typeName: string;
  readonly reserved: number;
  /** The game's own bytes after the record, when the map declares them. Kept so nothing is lost. */
  readonly extra: Uint8Array | null;
}

const ENTITY_BYTES = 24;

export function readEntities(
  f: ByteReader,
  count: number,
  game: string,
  extraBytes: number,
  worldSize: number,
): OgzEntity[] {
  const entities: OgzEntity[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = f.offset;
    if (f.remaining < ENTITY_BYTES)
      throw new OgzError(
        "truncated",
        `The entity table ends at entity ${index} of ${count}.`,
        at,
      );
    const x = f.f32("an entity x");
    const y = f.f32("an entity y");
    const z = f.f32("an entity z");
    const attr1 = f.i16("an entity attribute");
    const attr2 = f.i16("an entity attribute");
    const attr3 = f.i16("an entity attribute");
    const attr4 = f.i16("an entity attribute");
    const attr5 = f.i16("an entity attribute");
    const type = f.u8("an entity type");
    const reserved = f.u8("an entity reserved byte");
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
      throw new OgzError("bad-entity", `Entity ${index} has a position that is not a number.`, at);
    if (type > 200) throw new OgzError("bad-entity", `Entity ${index} has type ${type}, which no game uses.`, at);
    const extra = extraBytes > 0 ? f.bytes(extraBytes, `entity ${index} game data`) : null;
    entities.push(
      Object.freeze({
        index,
        x,
        y,
        z,
        attr1,
        attr2,
        attr3,
        attr4,
        attr5,
        type,
        typeName: entityTypeName(type, game),
        reserved,
        extra,
      }),
    );
  }

  // The engine warns about entities outside the world but keeps them; so does the importer, in its report.
  void worldSize;
  return entities;
}

/** Light entities carry their own radius, intensity and colour: `attr1` radius, `attr2` intensity, `attr3` rgb. */
export interface OgzLight extends OgzEntity {
  readonly radius: number;
  readonly intensity: number;
  readonly colour: number;
}

export const isLight = (entity: OgzEntity): boolean => entity.type === 1 || entity.type === 7;

export function lightOf(entity: OgzEntity): OgzLight {
  return {
    ...entity,
    radius: Math.abs(entity.attr1),
    intensity: Math.abs(entity.attr2),
    colour: ((entity.attr3 & 0xff) << 16) | ((entity.attr4 & 0xff) << 8) | (entity.attr5 & 0xff),
  };
}
