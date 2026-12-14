/**
 * OGZ12 — true size, and the person who proves it.
 *
 * One Cube 2 unit is one Penteract unit, the same 1:1 rule that makes a GMod map fit the world it came from. Nothing
 * is normalised and nothing is fitted: a 1024-unit map is 1024 units across, and its player is the source game's
 * player. The numbers below are `fpsgame`'s own: a player is 14 units tall with a radius of 4.1 (`newplayer()` in
 * `src/fpsgame/game.cpp` sets `player1->height = 14` and `player1->radius = 4.1`).
 */
import type { OgzHeader } from "./header";

export const SOURCE_PLAYER_HEIGHT = 14;
export const SOURCE_PLAYER_RADIUS = 4.1;
/** A doorway in Sauerbraten is 16 units high and 8 wide: one texture tile per two units. */
export const SOURCE_DOOR_HEIGHT = 16;

export interface ScaleReport {
  /** Units of Penteract per unit of the source game. Always 1: the importer never rescales. */
  readonly unitsPerSourceUnit: 1;
  readonly worldSize: number;
  /** The size of the geometry after import, in Penteract units. */
  readonly span: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  readonly sourcePlayerHeight: number;
  readonly sourcePlayerRadius: number;
  /** How many source players fit in the map's height, so a person can check the map against the game. */
  readonly playerHeightsTall: number;
  readonly sentence: string;
}

export function scaleReport(
  header: OgzHeader,
  span: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] } = {
    min: [0, 0, 0],
    max: [header.worldSize, header.worldSize, header.worldSize],
  },
): ScaleReport {
  const height = Math.max(1, span.max[2] - span.min[2]);
  return Object.freeze({
    unitsPerSourceUnit: 1 as const,
    worldSize: header.worldSize,
    span,
    sourcePlayerHeight: SOURCE_PLAYER_HEIGHT,
    sourcePlayerRadius: SOURCE_PLAYER_RADIUS,
    playerHeightsTall: Math.round((height / SOURCE_PLAYER_HEIGHT) * 10) / 10,
    sentence: `One map unit is one Penteract unit. This map is ${header.worldSize} units across, and its own player is ${SOURCE_PLAYER_HEIGHT} units tall.`,
  });
}
