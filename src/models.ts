/**
 * OGZ08 — the map's own model files, read in the four formats Cube 2 loads.
 *
 * A mapmodel entity names a folder under `packages/models`; the engine loads `tris.md2` (or md3, mdl, iqm, obj) and
 * `skin.jpg`/`skin.png` from it, then walks up one folder if they are not there. This reader returns the geometry of
 * frame 0, the frame count, the skin names and the bounds, so a placement becomes a real object with its own size.
 * A format that is not read is refused by name; a model that is not found is reported with the folder it looked in.
 */
import { ByteReader } from "./bytes";
import type { OgzFileSource } from "./configs";

export type ModelFormat = "md2" | "md3" | "mdl" | "iqm" | "obj";

export interface ModelMesh {
  readonly name: string;
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly triangles: number;
  readonly skin: string | null;
}

export interface ParsedModel {
  readonly format: ModelFormat;
  readonly name: string;
  readonly frames: number;
  readonly skins: readonly string[];
  readonly meshes: readonly ModelMesh[];
  readonly triangles: number;
  readonly vertices: number;
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  /** The file's own unit scale, kept so a placement can be scaled the way the engine would. */
  readonly scale: number;
  readonly problems: readonly string[];
}

const ascii = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i]) out += String.fromCharCode(bytes[i]);
  return out;
};

const emptyBounds = (): { min: [number, number, number]; max: [number, number, number] } => ({
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
});

function boundsOf(meshes: readonly ModelMesh[]): { min: readonly [number, number, number]; max: readonly [number, number, number] } {
  const bounds = emptyBounds();
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = mesh.positions[i + axis];
        bounds.min[axis] = Math.min(bounds.min[axis], value);
        bounds.max[axis] = Math.max(bounds.max[axis], value);
      }
    }
  }
  if (!Number.isFinite(bounds.min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min: bounds.min, max: bounds.max };
}

export function detectModelFormat(bytes: Uint8Array, path = ""): ModelFormat | null {
  if (bytes.length > 4 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x50 && bytes[3] === 0x32) return "md2";
  if (bytes.length > 4 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x50 && bytes[3] === 0x33) return "md3";
  if (bytes.length > 4 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x50 && bytes[3] === 0x4f) return "mdl";
  if (bytes.length > 16 && ascii(bytes.subarray(0, 15)) === "INTERQUAKEMESH") return "iqm";
  const extension = path.toLowerCase().split(".").pop();
  if (extension === "obj") return "obj";
  if (extension === "md2" || extension === "md3" || extension === "mdl" || extension === "iqm") return extension;
  return null;
}

function readMd2(bytes: Uint8Array): ParsedModel {
  const f = new ByteReader(bytes, "md2 model");
  f.skip(4, "the md2 magic");
  const version = f.i32("the md2 version");
  f.i32("the skin width");
  f.i32("the skin height");
  const frameSize = f.i32("the frame size");
  const numSkins = f.i32("the skin count");
  const numVerts = f.i32("the vertex count");
  const numSt = f.i32("the texture coordinate count");
  const numTris = f.i32("the triangle count");
  f.i32("the glcmds count");
  const ofsSkins = f.i32("the skin offset");
  const ofsSt = f.i32("the texture coordinate offset");
  const ofsTris = f.i32("the triangle offset");
  const ofsFrames = f.i32("the frame offset");
  f.i32("the glcmds offset");
  f.i32("the end offset");
  const problems: string[] = [];
  if (version !== 8) problems.push(`The md2 version is ${version}; only version 8 is read.`);
  if (numVerts <= 0 || numTris <= 0) problems.push("The md2 model has no triangles.");

  const skins: string[] = [];
  for (let i = 0; i < Math.max(0, Math.min(numSkins, 64)); i += 1) {
    skins.push(ascii(bytes.subarray(ofsSkins + i * 64, ofsSkins + (i + 1) * 64)));
  }
  const uvs = new Float32Array(Math.max(0, numSt) * 2);
  for (let i = 0; i < numSt; i += 1) {
    const at = ofsSt + i * 8;
    if (at + 8 > bytes.length) break;
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, 8);
    uvs[i * 2] = view.getFloat32(0, true);
    uvs[i * 2 + 1] = view.getFloat32(4, true);
  }
  const indices = new Uint32Array(Math.max(0, numTris) * 3);
  const uvIndices = new Uint32Array(Math.max(0, numTris) * 3);
  for (let i = 0; i < numTris; i += 1) {
    const at = ofsTris + i * 12;
    if (at + 12 > bytes.length) break;
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, 12);
    for (let corner = 0; corner < 3; corner += 1) {
      indices[i * 3 + corner] = view.getUint16(corner * 2, true);
      uvIndices[i * 3 + corner] = view.getUint16(6 + corner * 2, true);
    }
  }

  const frames = frameSize > 0 ? Math.max(1, Math.floor((bytes.length - ofsFrames) / frameSize)) : 0;
  const frameAt = ofsFrames;
  const view = new DataView(bytes.buffer, bytes.byteOffset + frameAt, Math.min(frameSize || 40, bytes.length - frameAt));
  const scale = [view.getFloat32(0, true), view.getFloat32(4, true), view.getFloat32(8, true)] as const;
  const translate = [view.getFloat32(12, true), view.getFloat32(16, true), view.getFloat32(20, true)] as const;
  const positions = new Float32Array(Math.max(0, numVerts) * 3);
  for (let i = 0; i < numVerts; i += 1) {
    const at = frameAt + 40 + i * 4;
    if (at + 4 > bytes.length) break;
    for (let axis = 0; axis < 3; axis += 1) positions[i * 3 + axis] = bytes[at + axis] * scale[axis] + translate[axis];
  }
  const meshUvs = new Float32Array(indices.length * 2);
  for (let i = 0; i < indices.length; i += 1) {
    meshUvs[i * 2] = uvs[uvIndices[i] * 2] ?? 0;
    meshUvs[i * 2 + 1] = uvs[uvIndices[i] * 2 + 1] ?? 0;
  }
  const meshes: ModelMesh[] = [
    Object.freeze({
      name: "md2",
      positions,
      uvs: meshUvs,
      indices,
      triangles: Math.floor(indices.length / 3),
      skin: skins[0] ?? null,
    }),
  ];
  const bounds = boundsOf(meshes);
  return Object.freeze({
    format: "md2",
    name: ascii(bytes.subarray(frameAt + 24, frameAt + 40)),
    frames,
    skins: Object.freeze(skins),
    meshes: Object.freeze(meshes),
    triangles: Math.floor(indices.length / 3),
    vertices: numVerts,
    bounds,
    scale: scale[0] || 1,
    problems: Object.freeze(problems),
  });
}

function readMd3(bytes: Uint8Array): ParsedModel {
  const f = new ByteReader(bytes, "md3 model");
  f.skip(4, "the md3 magic");
  const version = f.i32("the md3 version");
  const name = ascii(f.bytes(64, "the md3 name"));
  f.i32("the md3 flags");
  const numFrames = f.i32("the frame count");
  f.i32("the tag count");
  const numSurfaces = f.i32("the surface count");
  f.i32("the skin count");
  f.i32("the frame offset");
  f.i32("the tag offset");
  let surfaceOffset = f.i32("the surface offset");
  const problems: string[] = [];
  if (version !== 15) problems.push(`The md3 version is ${version}; only version 15 is read.`);

  const meshes: ModelMesh[] = [];
  const skins: string[] = [];
  for (let surface = 0; surface < Math.min(numSurfaces, 64); surface += 1) {
    if (surfaceOffset <= 0 || surfaceOffset + 108 > bytes.length) break;
    const g = new ByteReader(bytes.subarray(surfaceOffset), "md3 surface");
    g.skip(4, "the surface magic");
    const surfaceName = ascii(g.bytes(64, "the surface name"));
    g.i32("surface flags");
    const surfaceFrames = g.i32("surface frames");
    const numShaders = g.i32("shader count");
    const numVerts = g.i32("surface vertices");
    const numTris = g.i32("surface triangles");
    const ofsTriangles = g.i32("triangle offset");
    const ofsShaders = g.i32("shader offset");
    const ofsSt = g.i32("texture coordinate offset");
    const ofsSurfVerts = g.i32("surface vertex offset");
    const ofsEnd = g.i32("surface end");
    for (let i = 0; i < Math.min(numShaders, 8); i += 1) {
      const at = ofsShaders + i * 68;
      if (at + 64 <= bytes.length) skins.push(ascii(bytes.subarray(surfaceOffset + at, surfaceOffset + at + 64)));
    }
    const base = surfaceOffset;
    const indices = new Uint32Array(Math.max(0, numTris) * 3);
    for (let i = 0; i < numTris; i += 1) {
      const at = base + ofsTriangles + i * 12;
      if (at + 12 > bytes.length) break;
      const view = new DataView(bytes.buffer, bytes.byteOffset + at, 12);
      for (let corner = 0; corner < 3; corner += 1) indices[i * 3 + corner] = view.getInt32(corner * 4, true);
    }
    const uvs = new Float32Array(Math.max(0, numVerts) * 2);
    for (let i = 0; i < numVerts; i += 1) {
      const at = base + ofsSt + i * 8;
      if (at + 8 > bytes.length) break;
      const view = new DataView(bytes.buffer, bytes.byteOffset + at, 8);
      uvs[i * 2] = view.getFloat32(0, true);
      uvs[i * 2 + 1] = view.getFloat32(4, true);
    }
    const positions = new Float32Array(Math.max(0, numVerts) * 3);
    // The vertex block has its own offset in the surface header; the header itself is 108 bytes, not the data start.
    const vertOffset = base + (ofsSurfVerts || 108);
    for (let i = 0; i < numVerts; i += 1) {
      const at = vertOffset + i * 8;
      if (at + 8 > bytes.length) break;
      const view = new DataView(bytes.buffer, bytes.byteOffset + at, 8);
      positions[i * 3] = view.getInt16(0, true) / 64;
      positions[i * 3 + 1] = view.getInt16(2, true) / 64;
      positions[i * 3 + 2] = view.getInt16(4, true) / 64;
    }
    meshes.push(
      Object.freeze({
        name: surfaceName,
        positions,
        uvs,
        indices,
        triangles: Math.floor(indices.length / 3),
        skin: skins[surface] ?? skins[0] ?? null,
      }),
    );
    if (ofsEnd <= 0) break;
    surfaceOffset = base + ofsEnd;
    void surfaceFrames;
  }
  return Object.freeze({
    format: "md3",
    name,
    frames: numFrames,
    skins: Object.freeze(skins),
    meshes: Object.freeze(meshes),
    triangles: meshes.reduce((total, mesh) => total + mesh.triangles, 0),
    vertices: meshes.reduce((total, mesh) => total + mesh.positions.length / 3, 0),
    bounds: boundsOf(meshes),
    scale: 1,
    problems: Object.freeze(problems),
  });
}

function readMdl(bytes: Uint8Array): ParsedModel {
  const f = new ByteReader(bytes, "mdl model");
  f.i32("the mdl ident");
  const version = f.i32("the mdl version");
  const scale = [f.f32("scale"), f.f32("scale"), f.f32("scale")] as const;
  const origin = [f.f32("origin"), f.f32("origin"), f.f32("origin")] as const;
  f.f32("the bounding radius");
  f.bytes(12, "the eye position");
  const numSkins = f.i32("the skin count");
  f.i32("the skin width");
  f.i32("the skin height");
  const numVerts = f.i32("the vertex count");
  const numTris = f.i32("the triangle count");
  const numFrames = f.i32("the frame count");
  f.i32("the sync type");
  f.i32("the flags");
  f.f32("the size");
  const problems: string[] = [];
  if (version !== 6) problems.push(`The mdl version is ${version}; only the Quake 1 version 6 is read.`);

  const stOffset = 84;
  const uvs = new Float32Array(Math.max(0, numVerts) * 2);
  for (let i = 0; i < numVerts; i += 1) {
    const at = stOffset + i * 12;
    if (at + 12 > bytes.length) break;
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, 12);
    // Skin coordinates are in pixels; the texture size gives 0…1 for a Penteract material.
    uvs[i * 2] = view.getInt32(4, true);
    uvs[i * 2 + 1] = view.getInt32(8, true);
  }
  const triOffset = stOffset + numVerts * 12;
  const indices = new Uint32Array(Math.max(0, numTris) * 3);
  for (let i = 0; i < numTris; i += 1) {
    const at = triOffset + i * 16;
    if (at + 16 > bytes.length) break;
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, 16);
    for (let corner = 0; corner < 3; corner += 1) indices[i * 3 + corner] = view.getInt32(4 + corner * 4, true);
  }
  const frameOffset = triOffset + numTris * 16;
  const positions = new Float32Array(Math.max(0, numVerts) * 3);
  for (let i = 0; i < numVerts; i += 1) {
    const at = frameOffset + 8 + i * 4;
    if (at + 4 > bytes.length) break;
    for (let axis = 0; axis < 3; axis += 1) positions[i * 3 + axis] = bytes[at + axis] * scale[axis] + origin[axis];
  }
  const meshes: ModelMesh[] = [
    Object.freeze({
      name: "mdl",
      positions,
      uvs,
      indices,
      triangles: Math.floor(indices.length / 3),
      skin: numSkins > 0 ? `skin ${numSkins} (embedded)` : null,
    }),
  ];
  return Object.freeze({
    format: "mdl",
    name: "mdl",
    frames: numFrames,
    skins: Object.freeze([]),
    meshes: Object.freeze(meshes),
    triangles: Math.floor(indices.length / 3),
    vertices: numVerts,
    bounds: boundsOf(meshes),
    scale: scale[0] || 1,
    problems: Object.freeze(problems),
  });
}

const VERTEX_TYPES = { position: 0, texcoord: 1 } as const;

function readIqm(bytes: Uint8Array): ParsedModel {
  const f = new ByteReader(bytes, "iqm model");
  f.skip(16, "the iqm magic");
  const version = f.i32("the iqm version");
  f.i32("the file size");
  f.i32("iqm flags");
  f.i32("text count");
  f.i32("text offset");
  const numMeshes = f.i32("mesh count");
  const ofsMeshes = f.i32("mesh offset");
  const numVertexArrays = f.i32("vertex array count");
  const numVertexes = f.i32("vertex count");
  const ofsVertexArrays = f.i32("vertex array offset");
  const numTriangles = f.i32("triangle count");
  const ofsTriangles = f.i32("triangle offset");
  f.i32("adjacency offset");
  const numJoints = f.i32("joint count");
  f.i32("joint offset");
  f.i32("pose count");
  f.i32("pose offset");
  f.i32("animation count");
  f.i32("animation offset");
  const numFrames = f.i32("frame count");
  f.i32("frame channels");
  f.i32("frame offset");
  f.i32("bounds offset");
  f.i32("comment count");
  f.i32("comment offset");
  f.i32("extension count");
  f.i32("extension offset");
  const problems: string[] = [];
  if (version !== 1) problems.push(`The iqm version is ${version}; version 1 is the one Cube 2 writes.`);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readComponents = (type: number, at: number): number => {
    switch (type) {
      case 1:
        return view.getUint8(at);
      case 2:
        return view.getInt16(at, true);
      case 3:
        return view.getUint16(at, true);
      case 4:
        return view.getInt32(at, true);
      case 7:
        return view.getFloat32(at, true);
      default:
        return view.getUint8(at);
    }
  };

  let positionArray: { offset: number; format: number; size: number } | null = null;
  let uvArray: { offset: number; format: number; size: number } | null = null;
  for (let i = 0; i < numVertexArrays; i += 1) {
    const at = ofsVertexArrays + i * 20;
    if (at + 20 > bytes.length) break;
    const type = view.getUint32(at, true);
    const format = view.getUint32(at + 8, true);
    const size = view.getUint32(at + 12, true);
    const offset = view.getUint32(at + 16, true);
    if (type === VERTEX_TYPES.position) positionArray = { offset, format, size };
    if (type === VERTEX_TYPES.texcoord) uvArray = { offset, format, size };
  }

  const meshes: ModelMesh[] = [];
  const perVertex = positionArray ? positionArray.size : 12;
  for (let i = 0; i < Math.min(numMeshes, 64); i += 1) {
    const at = ofsMeshes + i * 24;
    if (at + 24 > bytes.length) break;
    const meshName = ascii(bytes.subarray(at + 4, at + 8));
    const firstVertex = view.getUint32(at + 8, true);
    const vertexCount = view.getUint32(at + 12, true);
    const firstTriangle = view.getUint32(at + 16, true);
    const triangleCount = view.getUint32(at + 20, true);
    const positions = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    for (let v = 0; v < vertexCount; v += 1) {
      const vertexIndex = firstVertex + v;
      if (positionArray) {
        const base = positionArray.offset + vertexIndex * perVertex;
        if (base + 12 <= bytes.length) {
          for (let axis = 0; axis < 3; axis += 1) positions[v * 3 + axis] = readComponents(positionArray.format, base + axis * 4);
        }
      }
      if (uvArray) {
        const base = uvArray.offset + vertexIndex * uvArray.size;
        if (base + 8 <= bytes.length) {
          uvs[v * 2] = readComponents(uvArray.format, base);
          uvs[v * 2 + 1] = readComponents(uvArray.format, base + 4);
        }
      }
    }
    const indices = new Uint32Array(triangleCount * 3);
    for (let t = 0; t < triangleCount; t += 1) {
      const at3 = ofsTriangles + (firstTriangle + t) * 12;
      if (at3 + 12 > bytes.length) break;
      for (let corner = 0; corner < 3; corner += 1) indices[t * 3 + corner] = view.getUint32(at3 + corner * 4, true) - firstVertex;
    }
    meshes.push(
      Object.freeze({
        name: meshName || `mesh ${i}`,
        positions,
        uvs,
        indices,
        triangles: triangleCount,
        skin: null,
      }),
    );
  }
  void numVertexes;
  void numTriangles;
  void numJoints;
  void numFrames;
  return Object.freeze({
    format: "iqm",
    name: "iqm",
    frames: numFrames,
    skins: Object.freeze([]),
    meshes: Object.freeze(meshes),
    triangles: meshes.reduce((total, mesh) => total + mesh.triangles, 0),
    vertices: meshes.reduce((total, mesh) => total + mesh.positions.length / 3, 0),
    bounds: boundsOf(meshes),
    scale: 1,
    problems: Object.freeze(problems),
  });
}

function readObj(bytes: Uint8Array): ParsedModel {
  const text = ascii(bytes);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const meshUvs: number[] = [];
  const problems: string[] = [];
  let objects = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === "v" && parts.length >= 4) positions.push(Number(parts[1]), Number(parts[2]), Number(parts[3]));
    else if (parts[0] === "vt" && parts.length >= 3) uvs.push(Number(parts[1]), Number(parts[2]));
    else if (parts[0] === "o" || parts[0] === "g") objects += 1;
    else if (parts[0] === "f") {
      const corners = parts.slice(1);
      const resolved: { vertex: number; uv: number }[] = [];
      for (const corner of corners) {
        const [v, t] = corner.split("/");
        const vertex = Number(v);
        if (!Number.isFinite(vertex)) continue;
        resolved.push({ vertex: vertex < 0 ? positions.length / 3 + vertex : vertex - 1, uv: t ? Number(t) - 1 : -1 });
      }
      for (let i = 1; i + 1 < resolved.length; i += 1) {
        for (const corner of [resolved[0], resolved[i], resolved[i + 1]]) {
          indices.push(corner.vertex);
          meshUvs.push(uvs[corner.uv * 2] ?? 0, uvs[corner.uv * 2 + 1] ?? 0);
        }
      }
    }
  }
  if (indices.length === 0) problems.push("The OBJ file has no faces.");
  const meshes: ModelMesh[] = [
    Object.freeze({
      name: objects > 1 ? `obj (${objects} objects)` : "obj",
      positions: Float32Array.from(positions),
      uvs: Float32Array.from(meshUvs),
      indices: Uint32Array.from(indices),
      triangles: indices.length / 3,
      skin: null,
    }),
  ];
  return Object.freeze({
    format: "obj",
    name: "obj",
    frames: 1,
    skins: Object.freeze([]),
    meshes: Object.freeze(meshes),
    triangles: indices.length / 3,
    vertices: positions.length / 3,
    bounds: boundsOf(meshes),
    scale: 1,
    problems: Object.freeze(problems),
  });
}

export function readModel(bytes: Uint8Array, path = ""): ParsedModel {
  const format = detectModelFormat(bytes, path);
  if (!format) throw new Error(`${path || "This file"} is not a model format the importer reads (md2, md3, mdl, iqm, obj).`);
  switch (format) {
    case "md2":
      return readMd2(bytes);
    case "md3":
      return readMd3(bytes);
    case "mdl":
      return readMdl(bytes);
    case "iqm":
      return readIqm(bytes);
    case "obj":
      return readObj(bytes);
  }
}

export const MODEL_FILES = ["tris.md2", "tris.md3", "tris.mdl", "tris.iqm", "tris.obj"] as const;
export const MODEL_SKINS = ["skin.jpg", "skin.png", "skin.tga", "skin_01.jpg", "skin_01.png"] as const;

export interface ResolvedModel {
  readonly folder: string;
  readonly file: string | null;
  readonly skin: string | null;
  readonly model: ParsedModel | null;
  readonly searched: readonly string[];
  readonly problems: readonly string[];
}

/** Loads one `mapmodel` folder, walking up a level like the engine does when `tris.md2` is not in it. */
export function resolveModel(
  fs: OgzFileSource,
  folder: string,
  options: { readonly base?: string } = {},
): ResolvedModel {
  const base = (options.base ?? "packages/models").replace(/\/+$/, "");
  const clean = folder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const searched: string[] = [];
  const problems: string[] = [];
  const parts = clean.split("/").filter(Boolean);
  for (let depth = 0; depth <= 1 && parts.length - depth >= 0; depth += 1) {
    const directory = [base, ...parts.slice(0, parts.length - depth)].filter(Boolean).join("/");
    for (const file of MODEL_FILES) {
      const path = `${directory}/${file}`;
      searched.push(path);
      if (!fs.has(path)) continue;
      const bytes = fs.read(path);
      if (!bytes) continue;
      let model: ParsedModel | null = null;
      try {
        model = readModel(bytes, path);
      } catch (error) {
        problems.push(`${path}: ${(error as Error).message}`);
        continue;
      }
      const skinPath = MODEL_SKINS.map((skin) => `${directory}/${skin}`).find((candidate) => fs.has(candidate)) ?? null;
      return Object.freeze({ folder: clean, file: path, skin: skinPath, model, searched: Object.freeze(searched), problems: Object.freeze(problems) });
    }
  }
  problems.push(`No model file for "${clean}" in ${searched.slice(0, 5).join(", ")}.`);
  return Object.freeze({ folder: clean, file: null, skin: null, model: null, searched: Object.freeze(searched), problems: Object.freeze(problems) });
}
