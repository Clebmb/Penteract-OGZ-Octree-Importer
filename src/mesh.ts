/**
 * OGZ03 — the octree as a mesh, at true size.
 *
 * Every position comes from the twelve edge nibbles of a cube, exactly as `genfaceverts()` reads them, so a vertex is
 * an integer in world units and nothing is scaled, smoothed or guessed. A face is only dropped when the engine would
 * hide it too: the neighbour is entirely solid, the face lies flat on the shared plane, and both sides carry the same
 * material volume. Material volumes (water, lava, glass) get their own full-cube faces, inset so they never z-fight
 * with the solid wall behind them.
 *
 * The mesh is written in chunks. A chunk is an axis-aligned box of world units, built on its own, so a renderer can
 * keep the ones it needs and a big map does not become one buffer.
 */
import { MAT_AIR, MATF_VOLUME, TEX_SCALE } from "./format";
import { nodeAt, type OgzNode, type OgzOctree } from "./octree";

/** Corner flags of each face, in the engine's own order (`fv[6][4]` in `octa.cpp`). */
const FACE_CORNERS: readonly (readonly [number, number, number][])[] = [
  [
    [0, 1, 1],
    [0, 1, 0],
    [0, 0, 0],
    [0, 0, 1],
  ],
  [
    [1, 1, 1],
    [1, 0, 1],
    [1, 0, 0],
    [1, 1, 0],
  ],
  [
    [1, 0, 1],
    [0, 0, 1],
    [0, 0, 0],
    [1, 0, 0],
  ],
  [
    [0, 1, 0],
    [0, 1, 1],
    [1, 1, 1],
    [1, 1, 0],
  ],
  [
    [0, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [1, 0, 0],
  ],
  [
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
  ],
];

/** `C[]` and `R[]` from `octa.h`: the two axes a face's texture runs along. */
const C_AXIS = [1, 2, 0] as const;
const R_AXIS = [2, 0, 1] as const;

const edgeAt = (edges: Uint8Array, index: number, high: boolean): number =>
  high ? (edges[index] >> 4) & 0x0f : edges[index] & 0x0f;

export type SurfaceKind = "solid" | "volume";

export interface MeshGroup {
  readonly texture: number;
  /** The cube material the face belongs to. 0 is ordinary geometry; 1 water, 2 lava, 3 glass. */
  readonly material: number;
  readonly kind: SurfaceKind;
  /** First index in the chunk's index buffer, and how many indices the group covers. */
  readonly start: number;
  readonly count: number;
}

export interface MeshChunk {
  readonly origin: readonly [number, number, number];
  readonly size: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly groups: readonly MeshGroup[];
  readonly triangles: number;
  /** The world box the chunk's faces actually touch, so a renderer can cull it without the mesh. */
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
}

export interface MeshStats {
  readonly cubes: number;
  readonly faces: number;
  readonly culledFaces: number;
  readonly triangles: number;
  readonly vertices: number;
  readonly chunks: number;
  readonly waterFaces: number;
  readonly lavaFaces: number;
  readonly glassFaces: number;
  readonly clippedFaces: number;
}

export interface MapMesh {
  readonly chunks: readonly MeshChunk[];
  readonly stats: MeshStats;
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  readonly textureIds: readonly number[];
}

export interface MeshOptions {
  /** Edge of a chunk in world units. 64 keeps a map of 1024 units at 16 chunks across. */
  readonly chunkSize?: number;
  /** Ceiling on faces, so a hostile file cannot exhaust memory. */
  readonly maxFaces?: number;
  readonly onProgress?: (done: number, total: number) => void;
}

export interface FaceVertex {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const collectLeaves = (octree: OgzOctree): OgzNode[] => {
  const leaves: OgzNode[] = [];
  const walk = (node: OgzNode): void => {
    if (node.children) {
      for (const child of node.children) walk(child);
      return;
    }
    leaves.push(node);
  };
  for (const root of octree.roots) walk(root);
  return leaves;
};

/** The four corners of a face, in world units, exactly as `genfaceverts()` computes them. */
export function faceCorners(node: OgzNode, orient: number): FaceVertex[] {
  const [ox, oy, oz] = node.origin;
  const edges = node.edges;
  const solid = node.shape === "solid" || node.shape === "lod";
  return FACE_CORNERS[orient].map(([cx, cy, cz]) => {
    const nx = solid || !edges ? cx * 8 : edgeAt(edges, cz * 2 + cy, cx === 1);
    const ny = solid || !edges ? cy * 8 : edgeAt(edges, 4 + cx * 2 + cz, cy === 1);
    const nz = solid || !edges ? cz * 8 : edgeAt(edges, 8 + cy * 2 + cx, cz === 1);
    return {
      x: ox + (nx / 8) * node.size,
      y: oy + (ny / 8) * node.size,
      z: oz + (nz / 8) * node.size,
    };
  });
}

const volumeOf = (material: number): number => material & MATF_VOLUME;

/** The four corners with the repeated ones dropped, which is how a pushed face becomes a triangle. */
function uniqueCorners(corners: readonly FaceVertex[]): FaceVertex[] {
  const unique: FaceVertex[] = [];
  for (let i = 0; i < corners.length; i += 1) {
    const corner = corners[i];
    const previous = unique[unique.length - 1];
    const first = unique[0];
    if (previous && previous.x === corner.x && previous.y === corner.y && previous.z === corner.z) continue;
    if (i > 0 && first && first.x === corner.x && first.y === corner.y && first.z === corner.z) continue;
    unique.push(corner);
  }
  return unique;
}

/** How many corners a face really has after the engine's own de-duplication. */
export function faceVertexCount(node: OgzNode, orient: number): number {
  return uniqueCorners(faceCorners(node, orient)).length;
}

/**
 * A face is hidden when the neighbour is entirely solid, this face lies flat on the shared plane, and the material on
 * both sides is the same volume. Nothing else is culled: an exposed landscape face of any shape is always drawn.
 */
function faceIsHidden(octree: OgzOctree, node: OgzNode, orient: number, corners: readonly FaceVertex[]): boolean {
  const axis = orient >> 1;
  const positive = (orient & 1) === 1;
  const point: [number, number, number] = [
    node.origin[0] + node.size / 2,
    node.origin[1] + node.size / 2,
    node.origin[2] + node.size / 2,
  ];
  point[axis] = positive ? node.origin[axis] + node.size : node.origin[axis] - 1;
  const neighbour = nodeAt(octree, Math.floor(point[0]), Math.floor(point[1]), Math.floor(point[2]));
  if (!neighbour || neighbour.shape !== "solid") return false;
  if (volumeOf(neighbour.material) !== volumeOf(node.material)) return false;
  const plane = positive ? node.origin[axis] + node.size : node.origin[axis];
  return corners.every((corner) => {
    const value = axis === 0 ? corner.x : axis === 1 ? corner.y : corner.z;
    return value === plane;
  });
}

/** The uv of a world point on a face, in texture tiles: `TEX_SCALE` is eight units to the tile. */
function faceUv(
  corner: FaceVertex,
  orient: number,
  scale: number,
  offset: readonly [number, number],
  origin: { readonly u: number; readonly v: number },
): [number, number] {
  const axis = orient >> 1;
  const position = [corner.x, corner.y, corner.z];
  const cu = position[C_AXIS[axis]] / TEX_SCALE;
  const cv = position[R_AXIS[axis]] / TEX_SCALE;
  return [(cu - origin.u) * scale + origin.u + offset[0] / TEX_SCALE, (cv - origin.v) * scale + origin.v + offset[1] / TEX_SCALE];
}

interface ChunkBuilder {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  groups: Map<string, MeshGroup>;
  vertices: Map<string, number>;
  min: [number, number, number];
  max: [number, number, number];
  triangles: number;
}

const newChunk = (): ChunkBuilder => ({
  positions: [],
  normals: [],
  uvs: [],
  indices: [],
  groups: new Map(),
  vertices: new Map(),
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
  triangles: 0,
});

const chunkKeyOf = (origin: readonly number[], chunkSize: number): string =>
  `${Math.floor(origin[0] / chunkSize)},${Math.floor(origin[1] / chunkSize)},${Math.floor(origin[2] / chunkSize)}`;

export function buildMapMesh(octree: OgzOctree, options: MeshOptions = {}): MapMesh {
  const chunkSize = Math.max(8, options.chunkSize ?? 64);
  const maxFaces = options.maxFaces ?? 16_000_000;
  const leaves = collectLeaves(octree);
  const chunks = new Map<string, { origin: [number, number, number]; builder: ChunkBuilder }>();
  const textures = new Set<number>();
  let faces = 0;
  let culled = 0;
  let waterFaces = 0;
  let lavaFaces = 0;
  let glassFaces = 0;
  let clippedFaces = 0;
  let triangles = 0;
  let vertices = 0;

  const pushFace = (
    chunk: ChunkBuilder,
    corners: FaceVertex[],
    orient: number,
    texture: number,
    material: number,
    kind: SurfaceKind,
    scale: number,
    offset: readonly [number, number],
  ): void => {
    const unique = uniqueCorners(corners);
    if (unique.length < 3) return;

    const uvOrigin = { u: unique[0].x, v: unique[0].y };
    const groupKey = `${texture}:${material}:${kind}`;
    let group = chunk.groups.get(groupKey);
    if (!group) {
      group = Object.freeze({ texture, material, kind, start: chunk.indices.length, count: 0 });
      chunk.groups.set(groupKey, group);
    }
    const start = chunk.indices.length;
    const axis = orient >> 1;
    const normal = [0, 0, 0];
    normal[axis] = (orient & 1) === 1 ? 1 : -1;
    const cornerIndices: number[] = [];

    for (const corner of unique) {
      const key = `${corner.x}|${corner.y}|${corner.z}|${orient}`;
      let index = chunk.vertices.get(key);
      if (index === undefined) {
        index = chunk.positions.length / 3;
        chunk.positions.push(corner.x, corner.y, corner.z);
        chunk.normals.push(normal[0], normal[1], normal[2]);
        const uv = faceUv(corner, orient, scale, offset, uvOrigin);
        chunk.uvs.push(uv[0], uv[1]);
        chunk.vertices.set(key, index);
        chunk.min[0] = Math.min(chunk.min[0], corner.x);
        chunk.min[1] = Math.min(chunk.min[1], corner.y);
        chunk.min[2] = Math.min(chunk.min[2], corner.z);
        chunk.max[0] = Math.max(chunk.max[0], corner.x);
        chunk.max[1] = Math.max(chunk.max[1], corner.y);
        chunk.max[2] = Math.max(chunk.max[2], corner.z);
      }
      cornerIndices.push(index);
    }

    // Fan triangulation: a quad becomes two triangles, a triangle stays one. The index buffer holds triangles only.
    for (let i = 1; i + 1 < cornerIndices.length; i += 1) {
      chunk.indices.push(cornerIndices[0], cornerIndices[i], cornerIndices[i + 1]);
      chunk.triangles += 1;
      triangles += 1;
    }
    const accumulated = chunk.groups.get(groupKey) ?? group;
    chunk.groups.set(groupKey, Object.freeze({ ...accumulated, count: accumulated.count + (chunk.indices.length - start) }));
  };

  const chunkFor = (leaf: OgzNode): ChunkBuilder => {
    const key = chunkKeyOf(leaf.origin, chunkSize);
    let entry = chunks.get(key);
    if (!entry) {
      entry = {
        origin: [
          Math.floor(leaf.origin[0] / chunkSize) * chunkSize,
          Math.floor(leaf.origin[1] / chunkSize) * chunkSize,
          Math.floor(leaf.origin[2] / chunkSize) * chunkSize,
        ],
        builder: newChunk(),
      };
      chunks.set(key, entry);
    }
    return entry.builder;
  };

  const tick = (pass: number, index: number): void => {
    if (!options.onProgress) return;
    if (index % 1024 !== 0 && index !== leaves.length - 1) return;
    options.onProgress(pass * leaves.length + index + 1, leaves.length * 2);
  };

  // Two passes, so each chunk's index buffer holds one contiguous run per group: geometry first, then the material
  // volumes that must be drawn after it.
  for (let i = 0; i < leaves.length; i += 1) {
    tick(0, i);
    const leaf = leaves[i];
    if (leaf.shape !== "solid" && leaf.shape !== "normal" && leaf.shape !== "lod") continue;
    const chunk = chunkFor(leaf);
    for (let orient = 0; orient < 6; orient += 1) {
      const corners = faceCorners(leaf, orient);
      if (faceIsHidden(octree, leaf, orient, corners)) {
        culled += 1;
        continue;
      }
      const texture = leaf.textures[orient] ?? 1;
      textures.add(texture);
      pushFace(chunk, corners, orient, texture, MAT_AIR, "solid", 1, [0, 0]);
      faces += 1;
    }
    if (faces > maxFaces)
      throw new Error(`The map needs more than ${maxFaces.toLocaleString()} faces, so the import was stopped.`);
  }

  for (let i = 0; i < leaves.length; i += 1) {
    tick(1, i);
    const leaf = leaves[i];
    const volume = volumeOf(leaf.material);
    if (volume === MAT_AIR) continue;
    const chunk = chunkFor(leaf);
    for (let orient = 0; orient < 6; orient += 1) {
      const axis = orient >> 1;
      const positive = (orient & 1) === 1;
      // Inset the sides so a water wall never z-fights with the rock behind it, and lift the surface so a pool's top
      // shows above the floor, the way the engine draws its water plane.
      const shift = axis === 2 ? (positive ? 0.4 : -0.4) : positive ? -0.15 : 0.15;
      const plane = (positive ? leaf.origin[axis] + leaf.size : leaf.origin[axis]) + shift;
      const full = FACE_CORNERS[orient].map(([cx, cy, cz]) => {
        const coordinates = [
          leaf.origin[0] + cx * leaf.size,
          leaf.origin[1] + cy * leaf.size,
          leaf.origin[2] + cz * leaf.size,
        ];
        coordinates[axis] = plane;
        return { x: coordinates[0], y: coordinates[1], z: coordinates[2] };
      });
      const neighbourPoint: [number, number, number] = [
        leaf.origin[0] + leaf.size / 2,
        leaf.origin[1] + leaf.size / 2,
        leaf.origin[2] + leaf.size / 2,
      ];
      neighbourPoint[axis] = positive ? leaf.origin[axis] + leaf.size : leaf.origin[axis] - 1;
      const neighbour = nodeAt(
        octree,
        Math.floor(neighbourPoint[0]),
        Math.floor(neighbourPoint[1]),
        Math.floor(neighbourPoint[2]),
      );
      if (neighbour && volumeOf(neighbour.material) === volume) {
        culled += 1;
        continue;
      }
      const texture = leaf.textures[orient] ?? 1;
      textures.add(texture);
      pushFace(chunk, full, orient, texture, leaf.material, "volume", 1, [0, 0]);
      faces += 1;
      if (volume === 1) waterFaces += 1;
      else if (volume === 2) lavaFaces += 1;
      else if (volume === 3) glassFaces += 1;
      if (leaf.material & 24) clippedFaces += 1;
    }
    if (faces > maxFaces)
      throw new Error(`The map needs more than ${maxFaces.toLocaleString()} faces, so the import was stopped.`);
  }

  for (const entry of chunks.values()) vertices += entry.builder.positions.length / 3;

  const out: MeshChunk[] = [];
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const { origin, builder } of chunks.values()) {
    if (builder.indices.length === 0) continue;
    out.push(
      Object.freeze({
        origin,
        size: chunkSize,
        positions: Float32Array.from(builder.positions),
        normals: Float32Array.from(builder.normals),
        uvs: Float32Array.from(builder.uvs),
        indices: Uint32Array.from(builder.indices),
        groups: Object.freeze(Array.from(builder.groups.values())),
        triangles: builder.triangles,
        bounds: {
          min: builder.min as readonly [number, number, number],
          max: builder.max as readonly [number, number, number],
        },
      }),
    );
    for (let i = 0; i < 3; i += 1) {
      min[i] = Math.min(min[i], builder.min[i]);
      max[i] = Math.max(max[i], builder.max[i]);
    }
  }
  if (out.length === 0) {
    min[0] = min[1] = min[2] = 0;
    max[0] = max[1] = max[2] = 0;
  }

  return Object.freeze({
    chunks: Object.freeze(out),
    stats: Object.freeze({
      cubes: leaves.length,
      faces,
      culledFaces: culled,
      triangles,
      vertices,
      chunks: out.length,
      waterFaces,
      lavaFaces,
      glassFaces,
      clippedFaces,
    }),
    bounds: { min, max },
    textureIds: Object.freeze(Array.from(textures).sort((a, b) => a - b)),
  });
}
