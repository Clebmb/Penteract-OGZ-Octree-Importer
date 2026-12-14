/**
 * OGZ02/OGZ06 — everything after the octree: lightmaps, PVS and the blendmap.
 *
 * The importer keeps the numbers and drops the pixels: a lightmap page is 512 × 512 × 3 or 4 bytes, and a map often
 * carries dozens. They are measured and skipped so the reader can prove it reached the end of the file, and the
 * report says the map's baked light is not applied rather than pretending it was.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import { LM_ALPHA, LM_BUMPMAP1, LM_PACK, LM_TYPE } from "./format";
import type { OgzHeader } from "./header";

export interface OgzLightmaps {
  readonly count: number;
  readonly bytes: number;
  readonly rgb: number;
  readonly rgba: number;
  readonly pages: readonly { readonly type: number; readonly bytesPerPixel: number; readonly unlit: boolean }[];
}

export function readLightmaps(f: ByteReader, header: OgzHeader): OgzLightmaps {
  const start = f.offset;
  const pages: { type: number; bytesPerPixel: number; unlit: boolean }[] = [];
  let rgb = 0;
  let rgba = 0;
  for (let i = 0; i < header.lightmaps; i += 1) {
    const at = f.offset;
    let type = 0;
    let unlit = false;
    if (header.version >= 17) {
      const raw = f.u8("a lightmap type");
      type = raw & 0x7f;
      if (header.version >= 20 && raw & 0x80) {
        f.skip(4, "a lightmap's unlit pixel");
        unlit = true;
      }
    }
    let bpp = 3;
    if (type & LM_ALPHA && (type & LM_TYPE) !== LM_BUMPMAP1) bpp = 4;
    if (bpp === 4) rgba += 1;
    else rgb += 1;
    const bytes = bpp * LM_PACK * LM_PACK;
    if (f.remaining < bytes)
      throw new OgzError(
        "truncated",
        `Lightmap ${i + 1} of ${header.lightmaps} needs ${bytes} bytes and the file has ${f.remaining}.`,
        at,
      );
    f.skip(bytes, "a lightmap page");
    pages.push({ type, bytesPerPixel: bpp, unlit });
  }
  return Object.freeze({
    count: header.lightmaps,
    bytes: f.offset - start,
    rgb,
    rgba,
    pages: Object.freeze(pages),
  });
}

export interface OgzPvs {
  readonly cells: number;
  readonly bytes: number;
  readonly waterPlanes: number;
  readonly dataBytes: number;
}

export function readPvs(f: ByteReader, header: OgzHeader): OgzPvs | null {
  if (header.version < 25 || header.numPvs <= 0) return null;
  const start = f.offset;
  let total = f.u32("the PVS length");
  let waterPlanes = 0;
  if (total & 0x80000000) {
    total &= ~0x80000000;
    waterPlanes = f.u32("the water plane count");
    if (waterPlanes > 1 << 16) throw new OgzError("bad-pvs", `The PVS claims ${waterPlanes} water planes.`, start);
    for (let i = 0; i < waterPlanes; i += 1) f.i32("a water plane height");
  }
  if (total > f.remaining)
    throw new OgzError("bad-pvs", `The PVS is ${total} bytes long and the file has ${f.remaining}.`, start);
  let lengths = 0;
  for (let i = 0; i < header.numPvs; i += 1) lengths += f.u16("a PVS cell length");
  if (lengths !== total)
    throw new OgzError("bad-pvs", `The PVS cell lengths add to ${lengths} bytes but its header says ${total}.`, start);
  f.skip(total, "the PVS data");
  skipViewCells(f);
  return Object.freeze({ cells: header.numPvs, waterPlanes, dataBytes: total, bytes: f.offset - start });
}

/**
 * `loadviewcells()`: a leaf-mask byte, then eight children in order — an `i32` for a leaf, and a nested node read
 * *at that point* for a branch. A stack would read the siblings before the branch, so this recurses.
 */
function skipViewCells(f: ByteReader): void {
  let nodes = 0;
  const node = (depth: number): void => {
    nodes += 1;
    if (depth > 40 || nodes > 1 << 22)
      throw new OgzError("bad-pvs", "The PVS view-cell tree is deeper than the world allows.", f.offset);
    const mask = f.u8("a view-cell mask");
    for (let i = 0; i < 8; i += 1) {
      if (mask & (1 << i)) f.i32("a view cell");
      else node(depth + 1);
    }
  };
  node(0);
}

export interface OgzBlendmap {
  readonly type: number;
  readonly nodes: number;
  readonly bytes: number;
}

const BM_BRANCH = 0;
const BM_SOLID = 1;
const BM_IMAGE = 2;
const BM_IMAGE_BYTES = 64 * 64;

export function readBlendmap(f: ByteReader, header: OgzHeader): OgzBlendmap | null {
  if (header.version < 28 || header.blendmap === 0) return null;
  const start = f.offset;
  let nodes = 0;
  const walk = (depth: number): void => {
    nodes += 1;
    if (depth > 12) throw new OgzError("bad-blendmap", "The blendmap is deeper than its own limit.", f.offset);
    const type = f.u8("a blendmap node");
    if (type === BM_SOLID) f.skip(1, "a blendmap value");
    else if (type === BM_IMAGE) f.skip(BM_IMAGE_BYTES, "a blendmap tile");
    else if (type === BM_BRANCH) for (let i = 0; i < 4; i += 1) walk(depth + 1);
    else throw new OgzError("bad-blendmap", `A blendmap node has type ${type}, and only 0, 1 and 2 exist.`, f.offset);
  };
  walk(0);
  return Object.freeze({ type: BM_BRANCH, nodes, bytes: f.offset - start });
}
