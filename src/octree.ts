/**
 * OGZ02/OGZ03 — the octree, read exactly as `loadc()` does.
 *
 * A node is one type byte plus a payload: six textures, an optional material, optional merge data and optional
 * per-face surface data. `savec()` writes geometry depth-first, so this reader is a mirror of it: every branch in
 * `loadc` has a branch here, and every byte a surface can carry is consumed by the same rule that wrote it.
 *
 * The geometry itself (the twelve edge spans) is kept verbatim; [mesh.ts](./mesh.ts) turns it into vertices.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import {
  MAT_AIR,
  OCTSAV,
  OLD_MATERIALS,
  convertOldMaterial,
  longTextures,
} from "./format";
import type { OgzHeader } from "./header";

export type CubeShape = "children" | "lod" | "empty" | "solid" | "normal";

export interface OgzNode {
  readonly shape: CubeShape;
  readonly origin: readonly [number, number, number];
  readonly size: number;
  readonly children: readonly OgzNode[] | null;
  readonly textures: readonly number[];
  readonly material: number;
  readonly merged: number;
  /** Twelve edge bytes for a `normal` cube; all-solid or all-empty for the other shapes. */
  readonly edges: Uint8Array | null;
  /** Per-face surface data: how many vertex bytes the file carried. Kept as a number, not as geometry. */
  readonly surfaceVerts: number;
}

export interface OctreeStats {
  readonly nodes: number;
  readonly leaves: number;
  readonly empty: number;
  readonly solid: number;
  readonly normal: number;
  readonly surfaces: number;
  readonly largestLeaf: number;
  readonly smallestLeaf: number;
  readonly bytes: number;
}

export interface OgzOctree {
  /** The eight root children, each `worldSize / 2` across. */
  readonly roots: readonly OgzNode[];
  readonly worldSize: number;
  readonly stats: OctreeStats;
}

const solidEdges = (): Uint8Array => {
  const edges = new Uint8Array(12);
  edges.fill(0x80);
  return edges;
};

const emptyTextures = (): number[] => [1, 1, 1, 1, 1, 1];

interface ReadState {
  readonly f: ByteReader;
  readonly version: number;
  nodes: number;
  leaves: number;
  empty: number;
  solid: number;
  normal: number;
  surfaces: number;
  smallest: number;
  largest: number;
  guard: number;
}

/**
 * The ≤31 surface block. `surfacecompat` is 16 bytes; a surface whose `layer` bit 1 is set appends a second
 * 16-byte record to the same loop, which is why `numsurfs` grows instead of the loop being nested.
 */
function readCompatSurfaces(f: ByteReader, mask: number, state: ReadState): number {
  let verts = 0;
  let numSurfs = 6;
  for (let i = 0; i < numSurfs; i += 1) {
    if (i >= 6 || (mask & (1 << i)) !== 0) {
      const layer = f.bytes(16, "a face's surface")[15];
      if (i < 6) {
        if (mask & 0x40) f.skip(12, "a face's normals");
        if (layer & 2) numSurfs += 1;
        verts += 1;
        state.surfaces += 1;
      }
      if (numSurfs > 12)
        throw new OgzError("bad-cube", "A cube asks for more face surfaces than the engine can hold.", f.offset);
    }
  }
  return verts;
}

const COLUMNN_VERTS = (verts: number): number => (verts & 0x80 ? (verts & 0x0f) * 2 : verts & 0x0f);

/**
 * The ≥32 surface block. Total bytes per surface depend on `vertmask`; this mirrors the read order of `loadc`
 * line for line, including the flags it clears as it goes.
 */
function readModernSurfaces(f: ByteReader, state: ReadState): number {
  const surfmask = f.u8("a surface mask");
  const totalVerts = f.u8("a surface vertex count");
  let counted = 0;
  for (let i = 0; i < 6; i += 1) {
    if (!(surfmask & (1 << i))) continue;
    state.surfaces += 1;
    const record = f.bytes(4, "a face's surface");
    const vertmask = record[2];
    const numverts = record[3];
    const layerVerts = numverts & 0x0f;
    const total = COLUMNN_VERTS(numverts);
    if (total === 0) continue;
    counted += total;
    let hasXyz = (vertmask & 0x04) !== 0;
    let hasUv = (vertmask & 0x40) !== 0;
    let hasNorm = (vertmask & 0x80) !== 0;
    const duplicated = (numverts & 0x80) !== 0;

    if (layerVerts === 4) {
      if (hasXyz && vertmask & 0x01) {
        f.skip(8, "a face's four corners");
        hasXyz = false;
      }
      if (hasUv && vertmask & 0x02) {
        f.skip(duplicated ? 16 : 8, "a face's texture corners");
        hasUv = false;
      }
    }
    if (hasNorm && vertmask & 0x08) {
      f.skip(2, "a face's normal");
      hasNorm = false;
    }
    if (hasXyz || hasUv || hasNorm) {
      const per = (hasXyz ? 4 : 0) + (hasUv ? 4 : 0) + (hasNorm ? 2 : 0);
      f.skip(per * layerVerts, "a face's vertices");
    }
    if (duplicated) f.skip((hasUv ? 4 : 0) * layerVerts, "a face's second texture layer");
  }
  if (counted !== totalVerts)
    throw new OgzError(
      "bad-cube",
      `A cube's faces hold ${counted} vertices but its header says ${totalVerts}.`,
      f.offset,
    );
  return counted;
}

function swapOldTextures(textures: number[]): void {
  // `if(mapversion <= 11) { swap(texture[0], texture[4]); swap(texture[1], texture[5]); }`
  [textures[0], textures[4]] = [textures[4], textures[0]];
  [textures[1], textures[5]] = [textures[5], textures[1]];
}

function readCube(state: ReadState, origin: readonly [number, number, number], size: number): OgzNode {
  const { f, version } = state;
  state.nodes += 1;
  if (state.nodes > 8_000_000)
    throw new OgzError("bad-cube", "The octree holds more than eight million nodes.", f.offset);

  const at = f.offset;
  const typeByte = f.u8("a cube type");
  const kind = typeByte & 0x07;
  if (kind > OCTSAV.lod)
    throw new OgzError("bad-cube", `A cube at this offset has type ${kind}, and only 0 to 4 exist.`, at);

  if (kind === OCTSAV.children) {
    if (size <= 1) throw new OgzError("bad-cube", "A cube of size 1 cannot have children.", at);
    const half = size >> 1;
    const children: OgzNode[] = [];
    for (let i = 0; i < 8; i += 1) {
      children.push(
        readCube(state, [origin[0] + (i & 1) * half, origin[1] + ((i >> 1) & 1) * half, origin[2] + ((i >> 2) & 1) * half], half),
      );
    }
    return Object.freeze({
      shape: "children",
      origin,
      size,
      children,
      textures: emptyTextures(),
      material: MAT_AIR,
      merged: 0,
      edges: null,
      surfaceVerts: 0,
    });
  }

  let edges: Uint8Array | null = null;
  if (kind === OCTSAV.normal) edges = Uint8Array.from(f.bytes(12, "a cube's edges"));
  else if (kind === OCTSAV.solid) edges = solidEdges();
  else edges = new Uint8Array(12);

  const textures: number[] = [];
  const wide = longTextures(version);
  for (let i = 0; i < 6; i += 1) textures.push(wide ? f.u16("a texture id") : f.u8("a texture id"));
  if (version < 7) f.skip(3, "the old cube padding");

  let material = MAT_AIR;
  let merged = 0;
  let surfaceVerts = 0;

  if (version <= 31) {
    const mask = f.u8("a cube mask");
    if (mask & 0x80) {
      const old = f.u8("a cube material");
      material = version < 27 ? (OLD_MATERIALS[old] ?? MAT_AIR) : convertOldMaterial(old);
    }
    if (mask & 0x3f) surfaceVerts = readCompatSurfaces(f, mask, state);
    if (version >= 20 && typeByte & 0x80) {
      const mergedByte = f.u8("a cube's merged faces");
      merged = mergedByte & 0x3f;
      if (mergedByte & 0x80) {
        const mergeMask = f.u8("a merge mask");
        for (let i = 0; i < 6; i += 1) if (mergeMask & (1 << i)) f.skip(8, "a merged face");
      }
    }
  } else {
    if (typeByte & 0x40) {
      if (version <= 32) material = convertOldMaterial(f.u8("a cube material"));
      else material = f.u16("a cube material");
    }
    if (typeByte & 0x80) merged = f.u8("a cube's merged faces");
    if (typeByte & 0x20) surfaceVerts = readModernSurfaces(f, state);
  }

  if (version <= 11) swapOldTextures(textures);

  const shape: CubeShape = kind === OCTSAV.empty ? "empty" : kind === OCTSAV.solid ? "solid" : "normal";
  if (shape === "empty") state.empty += 1;
  else if (shape === "solid") state.solid += 1;
  else state.normal += 1;
  state.leaves += 1;
  state.smallest = Math.min(state.smallest, size);
  state.largest = Math.max(state.largest, size);

  if (kind === OCTSAV.lod) {
    if (size <= 1) throw new OgzError("bad-cube", "A cube of size 1 cannot have children.", at);
    const half = size >> 1;
    const children: OgzNode[] = [];
    for (let i = 0; i < 8; i += 1) {
      children.push(
        readCube(state, [origin[0] + (i & 1) * half, origin[1] + ((i >> 1) & 1) * half, origin[2] + ((i >> 2) & 1) * half], half),
      );
    }
    return Object.freeze({
      shape: "lod",
      origin,
      size,
      children,
      textures: Object.freeze(textures),
      material,
      merged,
      edges,
      surfaceVerts,
    });
  }

  return Object.freeze({
    shape,
    origin,
    size,
    children: null,
    textures: Object.freeze(textures),
    material,
    merged,
    edges,
    surfaceVerts,
  });
}

export function readOctree(f: ByteReader, header: OgzHeader): OgzOctree {
  const start = f.offset;
  const state: ReadState = {
    f,
    version: header.version,
    nodes: 0,
    leaves: 0,
    empty: 0,
    solid: 0,
    normal: 0,
    surfaces: 0,
    smallest: Number.MAX_SAFE_INTEGER,
    largest: 0,
    guard: 0,
  };
  const rootSize = header.worldSize >> 1;
  const roots: OgzNode[] = [];
  for (let i = 0; i < 8; i += 1) {
    roots.push(
      readCube(state, [(i & 1) * rootSize, ((i >> 1) & 1) * rootSize, ((i >> 2) & 1) * rootSize], rootSize),
    );
  }
  return Object.freeze({
    roots: Object.freeze(roots),
    worldSize: header.worldSize,
    stats: Object.freeze({
      nodes: state.nodes,
      leaves: state.leaves,
      empty: state.empty,
      solid: state.solid,
      normal: state.normal,
      surfaces: state.surfaces,
      largestLeaf: state.largest,
      smallestLeaf: state.smallest === Number.MAX_SAFE_INTEGER ? 0 : state.smallest,
      bytes: f.offset - start,
    }),
  });
}

/**
 * The node that holds a point, found the way `lookupcube()` does — by descending the eight-way branch whose half
 * contains it. Used for face culling: a face is only hidden when its neighbour is entirely solid.
 */
export function nodeAt(octree: OgzOctree, x: number, y: number, z: number): OgzNode | null {
  if (x < 0 || y < 0 || z < 0 || x >= octree.worldSize || y >= octree.worldSize || z >= octree.worldSize) return null;
  const rootSize = octree.worldSize >> 1;
  let node: OgzNode =
    octree.roots[(z >= rootSize ? 4 : 0) | (y >= rootSize ? 2 : 0) | (x >= rootSize ? 1 : 0)] ?? octree.roots[0];
  let guard = 0;
  while (node.children && guard < 64) {
    guard += 1;
    const half = node.size >> 1;
    if (half <= 0) break;
    const i =
      (x >= node.origin[0] + half ? 1 : 0) |
      (y >= node.origin[1] + half ? 2 : 0) |
      (z >= node.origin[2] + half ? 4 : 0);
    node = node.children[i];
  }
  return node ?? null;
}

/** True when the point is inside a cube the engine would treat as fully solid. */
export function isSolidAt(octree: OgzOctree, x: number, y: number, z: number): boolean {
  const node = nodeAt(octree, x, y, z);
  return node !== null && node.shape === "solid";
}
