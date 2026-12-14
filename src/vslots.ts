/**
 * OGZ02 — texture slots (version ≥ 30).
 *
 * A slot carries what a texture index cannot: scale, rotation, offset, scroll, layer, alpha and colour. The map
 * stores them in runs — a negative length repeats default slots — and each changed slot writes only the fields its
 * bit mask names. This reader keeps every field so the mesh can take its scale and rotation from the map itself.
 */
import { ByteReader } from "./bytes";
import { OgzError } from "./errors";
import { DEFAULT_SLOT, VSLOT } from "./format";

export interface OgzShaderParam {
  readonly name: string;
  readonly value: readonly [number, number, number, number];
}

export interface OgzVSlot {
  readonly index: number;
  /** `0` means this slot is the default one, inherited from another slot (`prev`) or from the engine. */
  readonly changed: number;
  readonly prev: number | null;
  readonly scale: number;
  readonly rotation: number;
  readonly offset: readonly [number, number];
  readonly scroll: readonly [number, number];
  readonly layer: number;
  readonly alpha: readonly [number, number];
  readonly colours: readonly [number, number, number];
  readonly params: readonly OgzShaderParam[];
}

const slotFromChanged = (changed: number): OgzVSlot =>
  Object.freeze({
    index: -1,
    changed,
    prev: null,
    scale: changed & VSLOT.scale ? 1 : DEFAULT_SLOT.scale,
    rotation: 0,
    offset: DEFAULT_SLOT.offset,
    scroll: DEFAULT_SLOT.scroll,
    layer: DEFAULT_SLOT.layer,
    alpha: DEFAULT_SLOT.alpha,
    colours: DEFAULT_SLOT.colorscale,
    params: [],
  });

export function readVarSlots(f: ByteReader, count: number): OgzVSlot[] {
  const slots: OgzVSlot[] = [];
  let left = count;
  const guard = count * 2 + 16;
  let steps = 0;
  while (left > 0) {
    steps += 1;
    if (steps > guard)
      throw new OgzError("bad-vslots", "The texture slot runs repeat more often than the slot count allows.", f.offset);
    const at = f.offset;
    const changed = f.i32("a slot change mask");
    if (changed < 0) {
      const repeat = -changed;
      if (repeat > left)
        throw new OgzError("bad-vslots", `A run of ${repeat} default slots overflows the ${left} slots left.`, at);
      for (let i = 0; i < repeat; i += 1) {
        const base = slotFromChanged(0);
        slots.push(Object.freeze({ ...base, index: slots.length }));
        left -= 1;
      }
      continue;
    }

    const prev = f.i32("a slot's parent");
    let scale: number = DEFAULT_SLOT.scale;
    let rotation: number = 0;
    let offset = DEFAULT_SLOT.offset;
    let scroll = DEFAULT_SLOT.scroll;
    let layer: number = DEFAULT_SLOT.layer;
    let alpha = DEFAULT_SLOT.alpha;
    let colours = DEFAULT_SLOT.colorscale;
    const params: OgzShaderParam[] = [];

    if (changed & VSLOT.shparam) {
      const numParams = f.u16("a shader parameter count");
      if (numParams > 1024) throw new OgzError("bad-vslots", `A slot claims ${numParams} shader parameters.`, at);
      for (let i = 0; i < numParams; i += 1) {
        const name = f.shortText("a shader parameter name");
        const value: [number, number, number, number] = [
          f.f32("a shader parameter"),
          f.f32("a shader parameter"),
          f.f32("a shader parameter"),
          f.f32("a shader parameter"),
        ];
        params.push(Object.freeze({ name, value: value as readonly [number, number, number, number] }));
      }
    }
    if (changed & VSLOT.scale) scale = f.f32("a slot scale");
    if (changed & VSLOT.rotation) rotation = f.i32("a slot rotation");
    if (changed & VSLOT.offset) offset = [f.i32("a slot offset"), f.i32("a slot offset")] as const;
    if (changed & VSLOT.scroll) {
      scroll = [f.f32("a slot scroll"), f.f32("a slot scroll")] as const;
    }
    if (changed & VSLOT.layer) layer = f.i32("a slot layer");
    if (changed & VSLOT.alpha) {
      alpha = [f.f32("a slot alpha"), f.f32("a slot alpha")] as const;
    }
    if (changed & VSLOT.color) {
      colours = [
        f.f32("a slot colour"),
        f.f32("a slot colour"),
        f.f32("a slot colour"),
      ] as readonly [number, number, number];
    }

    slots.push(
      Object.freeze({
        index: slots.length,
        changed,
        prev: prev >= 0 && prev < count ? prev : null,
        scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
        rotation,
        offset,
        scroll,
        layer,
        alpha,
        colours,
        params: Object.freeze(params),
      }),
    );
    left -= 1;
  }
  return slots;
}

/** The slot the mesh uses for a texture index: its own, or the chain of defaults it inherits from. */
export function slotFor(
  slots: readonly OgzVSlot[],
  index: number,
): { scale: number; rotation: number; offset: readonly [number, number]; layer: number; alpha: readonly [number, number] } {
  let slot = slots[index];
  let guard = 0;
  while (slot && slot.changed === 0 && slot.prev !== null && guard < 32) {
    slot = slots[slot.prev] ?? slot;
    guard += 1;
  }
  if (!slot) return { scale: 1, rotation: 0, offset: [0, 0], layer: 0, alpha: [0, 1] };
  return { scale: slot.scale, rotation: slot.rotation, offset: slot.offset, layer: slot.layer, alpha: slot.alpha };
}
