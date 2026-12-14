/**
 * OGZ02 / OGZ14 — gzip, and the bare `.oct` that is not gzipped.
 *
 * `opengzfile()` opens every map through zlib, but the bytes inside are an ordinary `.oct`. A file that starts with
 * `OCTA` is accepted as it is. Inflating uses the platform `DecompressionStream`, which the browser and Node both
 * have, so the plugin ships no inflate of its own.
 */
import { OgzError } from "./errors";

export const OGZ_LIMITS = Object.freeze({
  /** A compressed map above this is refused before a byte is inflated. */
  compressedBytes: 256 * 1024 * 1024,
  /** World size cap: 32,768 units is the largest Penteract world, and 2^15 is a legal worldsize. */
  maxWorldSize: 32768,
  /** Leaves a single import will mesh before it asks to be split. */
  maxCubes: 4_000_000,
  /** Entities a map may carry; the engine's own MAXENTS is 1<<13. */
  maxEntities: 1 << 13,
});

export interface InflatedMap {
  readonly data: Uint8Array;
  /** True when the file really was gzip: the `.ogz` case, as opposed to a bare `.oct`. */
  readonly gzip: boolean;
  readonly compressedBytes: number;
  readonly uncompressedBytes: number;
}

const startsWith = (bytes: Uint8Array, ascii: string): boolean => {
  if (bytes.length < ascii.length) return false;
  for (let i = 0; i < ascii.length; i += 1) if (bytes[i] !== ascii.charCodeAt(i)) return false;
  return true;
};

async function inflate(bytes: Uint8Array, limit: number): Promise<Uint8Array> {
  const Stream = (globalThis as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream;
  if (!Stream)
    throw new OgzError("gzip", "This browser cannot decompress gzip streams, so the map cannot be read.");
  const source = new Blob([bytes as BlobPart]).stream().pipeThrough(new Stream("gzip"));
  const reader = source.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new OgzError("too-big", `The map holds more than ${Math.round(limit / (1024 * 1024))} MB of data.`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

export async function inflateMap(
  input: Uint8Array,
  limits: { compressedBytes: number } = OGZ_LIMITS,
): Promise<InflatedMap> {
  if (input.byteLength === 0) throw new OgzError("not-ogz", "This file is empty, so it carries no map.");
  if (input.byteLength > limits.compressedBytes)
    throw new OgzError(
      "too-big",
      `The map is ${Math.round(input.byteLength / (1024 * 1024))} MB; the limit is ${Math.round(
        limits.compressedBytes / (1024 * 1024),
      )} MB.`,
    );

  if (startsWith(input, "OCTA")) {
    return {
      data: input,
      gzip: false,
      compressedBytes: input.byteLength,
      uncompressedBytes: input.byteLength,
    };
  }

  if (input[0] !== 0x1f || input[1] !== 0x8b) {
    const head = Array.from(input.subarray(0, 4))
      .map((byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : "?"))
      .join("");
    throw new OgzError("not-ogz", `This is not an octree map: it starts with "${head}", not "OCTA" or gzip.`);
  }

  let data: Uint8Array;
  try {
    data = await inflate(input, OGZ_LIMITS.compressedBytes * 16);
  } catch (error) {
    if (error instanceof OgzError) throw error;
    throw new OgzError("gzip", "The map's gzip stream is damaged and could not be decompressed.");
  }
  if (data.byteLength < 40) throw new OgzError("truncated", `The compressed map holds only ${data.byteLength} bytes.`);
  return { data, gzip: true, compressedBytes: input.byteLength, uncompressedBytes: data.byteLength };
}
