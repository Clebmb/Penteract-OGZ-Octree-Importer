/**
 * OGZ07 — entities as Penteract objects, with every attribute kept.
 *
 * `fpsgame` maps the shared entity types onto its own: light, mapmodel, playerstart, sound, particles, teleport,
 * teledest, jumppad, the pickups, and the game-specific box, barrel, platform, elevator and flag. A type this reader
 * does not know is still kept, named by its number, and listed; nothing is dropped in silence.
 */
import type { OgzEntity } from "./entities";
import type { ResolvedSound } from "./sounds";
import type { ResolvedModel } from "./models";

export type ObjectKind =
  | "spawn"
  | "light"
  | "spotlight"
  | "model"
  | "sound"
  | "particles"
  | "teleport"
  | "teleport-destination"
  | "jumppad"
  | "pickup"
  | "envmap"
  | "entity";

export interface OgzAttribute {
  readonly name: string;
  readonly value: number;
}

export interface OgzObject {
  /** Deterministic id, `ent-<index>`, so a reimport replaces an object instead of duplicating it. */
  readonly id: string;
  readonly kind: ObjectKind;
  readonly sourceType: number;
  readonly sourceName: string;
  readonly position: readonly [number, number, number];
  readonly yaw: number;
  readonly attributes: readonly OgzAttribute[];
  /** The model folder a mapmodel names, and what it resolved to. */
  readonly modelFolder: string | null;
  readonly model: { readonly file: string | null; readonly skin: string | null; readonly triangles: number; readonly height: number } | null;
  readonly sound: ResolvedSound | null;
  readonly notes: readonly string[];
}

export interface ObjectSet {
  readonly objects: readonly OgzObject[];
  /** Entity types the importer does not model, with their count and the numbers it saw. */
  readonly unknown: readonly { readonly typeName: string; readonly count: number }[];
}

const PICKUPS = new Set([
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
  "carrot",
  "base",
  "respawnpoint",
  "flag",
  "box",
  "barrel",
  "platform",
  "elevator",
  "monster",
]);

const attributesOf = (entity: OgzEntity, names: readonly string[]): OgzAttribute[] => {
  const values = [entity.attr1, entity.attr2, entity.attr3, entity.attr4, entity.attr5];
  return names.map((name, index) => Object.freeze({ name, value: values[index] ?? 0 }));
};

export function entitiesToObjects(
  entities: readonly OgzEntity[],
  options: {
    readonly sounds: readonly ResolvedSound[];
    readonly models: ReadonlyMap<number, ResolvedModel>;
    readonly modelFolders: readonly string[];
  },
): ObjectSet {
  const objects: OgzObject[] = [];
  const unknown = new Map<string, number>();

  for (const entity of entities) {
    const position = [entity.x, entity.y, entity.z] as const;
    const base = {
      id: `ent-${entity.index}`,
      sourceType: entity.type,
      sourceName: entity.typeName,
      position,
    } as const;

    switch (entity.type) {
      case 1: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "light",
            yaw: 0,
            attributes: attributesOf(entity, ["radius", "intensity", "red", "green", "blue"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      case 7: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "spotlight",
            yaw: entity.attr1,
            attributes: attributesOf(entity, ["radius", "intensity", "red", "green", "blue"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze(["A spotlight's cone is a light attribute the importer keeps; the beam itself is not rebuilt."]),
          }),
        );
        continue;
      }
      case 2: {
        const folder = options.modelFolders[entity.attr2] ?? null;
        const resolved = options.models.get(entity.attr2) ?? null;
        const notes: string[] = [];
        if (!folder) notes.push(`Mapmodel index ${entity.attr2} has no config entry naming a folder.`);
        else if (!resolved?.file) notes.push(`The model folder "${folder}" is not in the chosen game folder.`);
        objects.push(
          Object.freeze({
            ...base,
            kind: "model",
            yaw: entity.attr1,
            attributes: attributesOf(entity, ["angle", "index", "pitch", "roll", "scale"]),
            modelFolder: folder,
            model: resolved?.model
              ? Object.freeze({
                  file: resolved.file,
                  skin: resolved.skin,
                  triangles: resolved.model.triangles,
                  height: resolved.model.bounds.max[2] - resolved.model.bounds.min[2],
                })
              : null,
            sound: null,
            notes: Object.freeze(notes),
          }),
        );
        continue;
      }
      case 3: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "spawn",
            yaw: entity.attr1,
            attributes: attributesOf(entity, ["angle", "team", "unused", "unused", "unused"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      case 4: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "envmap",
            yaw: 0,
            attributes: attributesOf(entity, ["radius", "unused", "unused", "unused", "unused"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      case 5: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "particles",
            yaw: 0,
            attributes: attributesOf(entity, ["type", "value1", "value2", "value3", "unused"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      case 6: {
        const sound = options.sounds.find((entry) => entry.index === entity.attr1) ?? null;
        objects.push(
          Object.freeze({
            ...base,
            kind: "sound",
            yaw: 0,
            attributes: attributesOf(entity, ["sound index", "radius", "unused", "unused", "unused"]),
            modelFolder: null,
            model: null,
            sound,
            notes: Object.freeze(
              sound?.file ? [] : [`Sound index ${entity.attr1} is not in this game folder's mapsound table.`],
            ),
          }),
        );
        continue;
      }
      case 19: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "teleport",
            yaw: 0,
            attributes: attributesOf(entity, ["index", "model", "tag", "unused", "unused"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      case 20: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "teleport-destination",
            yaw: entity.attr1,
            attributes: attributesOf(entity, ["angle", "index", "unused", "unused", "unused"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      case 23: {
        objects.push(
          Object.freeze({
            ...base,
            kind: "jumppad",
            yaw: 0,
            attributes: attributesOf(entity, ["z push", "y push", "x push", "unused", "unused"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([]),
          }),
        );
        continue;
      }
      default: {
        if (PICKUPS.has(entity.typeName)) {
          objects.push(
            Object.freeze({
              ...base,
              kind: "pickup",
              yaw: entity.attr1,
              attributes: attributesOf(entity, ["angle", "index", "tag", "speed", "scale"]),
              modelFolder: null,
              model: null,
              sound: null,
              notes: Object.freeze([]),
            }),
          );
          continue;
        }
        unknown.set(entity.typeName, (unknown.get(entity.typeName) ?? 0) + 1);
        objects.push(
          Object.freeze({
            ...base,
            kind: "entity",
            yaw: entity.attr1,
            attributes: attributesOf(entity, ["attr1", "attr2", "attr3", "attr4", "attr5"]),
            modelFolder: null,
            model: null,
            sound: null,
            notes: Object.freeze([`Entity type ${entity.type} (${entity.typeName}) is kept as it is; Penteract has no object for it yet.`]),
          }),
        );
      }
    }
  }

  return Object.freeze({
    objects: Object.freeze(objects),
    unknown: Object.freeze(
      Array.from(unknown.entries())
        .map(([typeName, count]) => Object.freeze({ typeName, count }))
        .sort((a, b) => b.count - a.count || a.typeName.localeCompare(b.typeName)),
    ),
  });
}
