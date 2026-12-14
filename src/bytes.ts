/**
 * OGZ02 — a bounds-checked little-endian reader.
 *
 * Every field in an `.ogz` is little-endian, and every read is checked: a short file gives `truncated` with the
 * offset instead of a random number, so a corrupt map reports one sentence rather than a broken mesh.
 */
import { OgzError } from "./errors";

const latin1 = (bytes: Uint8Array): string => {
  // Map names and titles are ASCII; Latin-1 keeps a stray byte visible instead of throwing.
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
};

export class ByteReader {
  readonly data: Uint8Array;
  readonly label: string;
  private readonly view: DataView;
  private cursor = 0;

  constructor(data: Uint8Array, label = "map") {
    this.data = data;
    this.label = label;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get offset(): number {
    return this.cursor;
  }

  get remaining(): number {
    return this.data.byteLength - this.cursor;
  }

  seek(offset: number): void {
    if (offset < 0 || offset > this.data.byteLength)
      throw new OgzError("truncated", `The ${this.label} ends before byte ${offset}`, this.cursor);
    this.cursor = offset;
  }

  private need(count: number, what: string): number {
    if (count < 0) throw new OgzError("truncated", `A negative length (${count}) for ${what}`, this.cursor);
    if (this.cursor + count > this.data.byteLength)
      throw new OgzError(
        "truncated",
        `The ${this.label} ends inside ${what}: needed ${count} bytes, ${this.remaining} left`,
        this.cursor,
      );
    const at = this.cursor;
    this.cursor += count;
    return at;
  }

  u8(what = "a byte"): number {
    return this.view.getUint8(this.need(1, what));
  }

  i8(what = "a byte"): number {
    return this.view.getInt8(this.need(1, what));
  }

  u16(what = "a 16-bit value"): number {
    return this.view.getUint16(this.need(2, what), true);
  }

  i16(what = "a 16-bit value"): number {
    return this.view.getInt16(this.need(2, what), true);
  }

  u32(what = "a 32-bit value"): number {
    return this.view.getUint32(this.need(4, what), true);
  }

  i32(what = "a 32-bit value"): number {
    return this.view.getInt32(this.need(4, what), true);
  }

  f32(what = "a float"): number {
    return this.view.getFloat32(this.need(4, what), true);
  }

  bytes(count: number, what = "a block"): Uint8Array {
    const at = this.need(count, what);
    return this.data.subarray(at, at + count);
  }

  skip(count: number, what = "a block"): void {
    this.need(count, what);
  }

  text(count: number, what = "a string"): string {
    return latin1(this.bytes(count, what));
  }

  /** A `u16` length then that many bytes; the engine's own shape for var and slot names. */
  shortText(what = "a name"): string {
    return this.text(this.u16(`${what} length`), what);
  }
}
