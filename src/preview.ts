/**
 * OGZ03/OGZ11 — a rendered check: the imported mesh as a 320² PNG.
 *
 * The view is the one a map browser needs: a top-down isometric look at the whole map, flat-shaded by face normal, with
 * a depth buffer so a wall in front hides the wall behind it. Water and lava keep a tint so a pool is visible. It is a
 * preview, not a render of the game: the report says the map's textures and baked light are not applied to it.
 */
import type { MapMesh } from "./mesh";
import { encodePng } from "./png";

export interface PreviewOptions {
  readonly size?: number;
  /** Degrees around the map's vertical axis; 45 looks down on a corner the way the editor does. */
  readonly yaw?: number;
  readonly pitch?: number;
}

export interface PreviewResult {
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly trianglesDrawn: number;
}

const waterTint = [66, 122, 168] as const;
const lavaTint = [214, 84, 40] as const;
const glassTint = [150, 190, 200] as const;

const hashColour = (texture: number): [number, number, number] => {
  // A stable shade per texture index, so two textures are visibly different in a preview without decoding either.
  const base = [0.52, 0.52, 0.5] as const;
  const shift = ((texture * 37) % 23) / 100 - 0.11;
  return [base[0] + shift, base[1] + shift * 0.7, base[2] + shift * 0.4];
};

export function renderPreview(mesh: MapMesh, options: PreviewOptions = {}): PreviewResult {
  const size = Math.max(64, Math.min(1024, options.size ?? 320));
  const yaw = ((options.yaw ?? 45) * Math.PI) / 180;
  const pitch = ((options.pitch ?? 35) * Math.PI) / 180;
  const pixels = new Uint8Array(size * size * 3);
  const depth = new Float32Array(size * size).fill(Infinity);

  // A calm sky, so a map with holes still reads as a shape.
  for (let i = 0; i < size * size; i += 1) {
    const t = Math.floor((i / size) * 6);
    pixels[i * 3] = 30 + t;
    pixels[i * 3 + 1] = 34 + t;
    pixels[i * 3 + 2] = 42 + t;
  }

  const min = mesh.bounds.min;
  const max = mesh.bounds.max;
  const centre = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] as const;
  const extent = Math.max(1, max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const scale = (size * 0.86) / extent;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);

  const project = (x: number, y: number, z: number): [number, number, number] => {
    const dx = x - centre[0];
    const dy = y - centre[1];
    const dz = z - centre[2];
    const rx = dx * cosYaw - dy * sinYaw;
    const ry = dx * sinYaw + dy * cosYaw;
    const screenX = size / 2 + rx * scale;
    const screenY = size / 2 - (dz * cosPitch - ry * sinPitch) * scale;
    const viewZ = dz * sinPitch + ry * cosPitch;
    return [screenX, screenY, viewZ];
  };

  const light = [0.42, 0.36, 0.83] as const;
  let drawn = 0;

  const fill = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    colour: readonly [number, number, number],
  ): void => {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area === 0) return;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
        const w1 = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
        const z = w0 * az + w1 * bz + w2 * cz;
        const index = y * size + x;
        if (z >= depth[index]) continue;
        depth[index] = z;
        pixels[index * 3] = Math.max(0, Math.min(255, Math.round(colour[0] * 255)));
        pixels[index * 3 + 1] = Math.max(0, Math.min(255, Math.round(colour[1] * 255)));
        pixels[index * 3 + 2] = Math.max(0, Math.min(255, Math.round(colour[2] * 255)));
      }
    }
    drawn += 1;
  };

  for (const chunk of mesh.chunks) {
    const { positions, normals, indices, groups } = chunk;
    const grouped = new Map<number, { end: number; colour: readonly [number, number, number] }>();
    // A chunk's faces are ordered by group, so each group's index range is a run from its start to the next start.
    const starts = groups.map((group) => group.start).sort((a, b) => a - b);
    for (const group of groups) {
      const next = starts.find((start) => start > group.start) ?? indices.length;
      const base = group.material & 7;
      const tint = base === 1 ? waterTint : base === 2 ? lavaTint : base === 3 ? glassTint : null;
      const colour = tint ?? hashColour(group.texture);
      grouped.set(group.start, { end: next, colour: colour as readonly [number, number, number] });
    }

    for (let i = 0; i < indices.length; i += 3) {
      let colour: readonly [number, number, number] = [0.6, 0.6, 0.58];
      let bestStart = -1;
      for (const [start, entry] of grouped) {
        if (i >= start && i < entry.end && start > bestStart) {
          bestStart = start;
          colour = entry.colour;
        }
      }
      const a = indices[i];
      const b = indices[i + 1];
      const c = indices[i + 2];
      const nx = normals[a * 3];
      const ny = normals[a * 3 + 1];
      const nz = normals[a * 3 + 2];
      const lambert = Math.abs(nx * light[0] + ny * light[1] + nz * light[2]);
      const shade = 0.55 + 0.45 * lambert;
      const [pa, pb, pc] = [project(positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]), project(positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]), project(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2])];
      fill(pa[0], pa[1], pa[2], pb[0], pb[1], pb[2], pc[0], pc[1], pc[2], [colour[0] * shade, colour[1] * shade, colour[2] * shade]);
    }
  }

  return Object.freeze({ png: encodePng(size, size, pixels), width: size, height: size, trianglesDrawn: drawn });
}
