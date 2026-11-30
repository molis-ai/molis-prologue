/**
 * 超了字节上限的截图**整张缩小**，不是截掉一半，也不是整份丢掉（`D-46`）。
 *
 * 只认 8 位、不隔行的 PNG（灰、灰加透明、RGB、RGBA）——驱动交上来的窗口截图几乎都是这一种。认不出的（JPEG、
 * 调色板、16 位、隔行、坏文件）不猜，回 `undefined`，调用方照原来整份失败。缩法是按整数倍取块平均：图上一个点
 * 对应界面上 `factor × factor` 那一块，坐标乘 `factor` 就回到界面坐标系，调用方把这个倍数交给模型。
 *
 * 物理底线（`L5`）：解开之后的像素字节超过 `MAX_DECODED_BYTES` 就不解；解压时多出声明尺寸的数据当场停（压缩炸弹）。
 */

/** 解开之后最多这么多像素字节（约 8K 的 RGBA 两张）。防的是一张声明了十万乘十万的图把进程撑爆，不是业务上限。 */
const MAX_DECODED_BYTES = 256 * 1024 * 1024;

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;
/** 色彩类型 → 每像素几个字节（8 位）。调色板（3）不在里面。 */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 4: 2, 6: 4 };

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly colorType: number;
  readonly channels: number;
  /** 去过滤之后一行接一行，每行 `width * channels` 字节。 */
  readonly data: Uint8Array;
}

export interface FittedScreenshot {
  readonly bytes: Uint8Array;
  /** 缩小的整数倍。图上的坐标乘它才是界面坐标。 */
  readonly factor: number;
}

/** 缩到放得下 `maxBytes` 为止；缩不下或认不出回 `undefined`。 */
export async function fitScreenshot(bytes: Uint8Array, maxBytes: number): Promise<FittedScreenshot | undefined> {
  const image = await decodePng(bytes);
  if (image === undefined) return undefined;
  const longest = Math.max(image.width, image.height);
  // 字节数大致随边长的平方变：先按比例猜一个倍数，不够再往上加，倍数严格变大，所以一定停。
  let factor = Math.max(2, Math.ceil(Math.sqrt(bytes.byteLength / maxBytes)));
  while (factor <= longest) {
    const encoded = await encodePng(shrink(image, factor));
    if (encoded === undefined) return undefined;
    if (encoded.byteLength <= maxBytes) return { bytes: encoded, factor };
    factor = Math.max(factor + 1, Math.ceil(factor * Math.sqrt(encoded.byteLength / maxBytes)));
  }
  return undefined;
}

const u32 = (bytes: Uint8Array, at: number): number =>
  ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;

async function decodePng(bytes: Uint8Array): Promise<Pixels | undefined> {
  if (bytes.byteLength < 8 || SIGNATURE.some((byte, at) => bytes[at] !== byte)) return undefined;
  let header: { width: number; height: number; colorType: number; channels: number } | undefined;
  const compressed: Uint8Array[] = [];
  let at = 8;
  while (at + 12 <= bytes.byteLength) {
    const length = u32(bytes, at);
    const type = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!);
    if (at + 12 + length > bytes.byteLength) return undefined;
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      if (length !== 13) return undefined;
      const width = u32(data, 0), height = u32(data, 4);
      const [depth, colorType, compression, filter, interlace] = [data[8]!, data[9]!, data[10]!, data[11]!, data[12]!];
      const channels = CHANNELS[colorType];
      if (channels === undefined || depth !== 8 || compression !== 0 || filter !== 0 || interlace !== 0) return undefined;
      if (width === 0 || height === 0 || width * height * channels > MAX_DECODED_BYTES) return undefined;
      header = { width, height, colorType, channels };
    } else if (type === "IDAT") {
      if (header === undefined) return undefined;
      compressed.push(data);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + length;
  }
  if (header === undefined || compressed.length === 0) return undefined;
  const stride = header.width * header.channels;
  const raw = await transform(new DecompressionStream("deflate"), compressed, header.height * (stride + 1));
  if (raw === undefined || raw.byteLength !== header.height * (stride + 1)) return undefined;
  const data = unfilter(raw, stride, header.height, header.channels);
  return data === undefined ? undefined : { ...header, data };
}

/**
 * 喂进去、读出来。读和写同时走，免得背压互相等死。`limit` 给了就是读出来最多这么多：多一个字节就停下、回
 * `undefined`——一张声明了小尺寸、解开却没完没了的图在这里止住。
 */
async function transform(
  stream: CompressionStream | DecompressionStream,
  parts: readonly Uint8Array[],
  limit?: number,
): Promise<Uint8Array | undefined> {
  const writer = stream.writable.getWriter();
  const written = (async () => {
    for (const part of parts) await writer.write(part as Uint8Array<ArrayBuffer>);
    await writer.close();
  })().catch(() => undefined);
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (limit !== undefined && total > limit) {
        await reader.cancel().catch(() => undefined);
        return undefined;
      }
      chunks.push(value);
    }
  } catch {
    // 坏的压缩流：认不出，不猜。
    return undefined;
  } finally {
    await written;
  }
  const out = new Uint8Array(total);
  let filled = 0;
  for (const chunk of chunks) {
    out.set(chunk, filled);
    filled += chunk.byteLength;
  }
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function unfilter(raw: Uint8Array, stride: number, height: number, bpp: number): Uint8Array | undefined {
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    const source = y * (stride + 1) + 1, row = y * stride, above = row - stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? out[row + x - bpp]! : 0;
      const b = y > 0 ? out[above + x]! : 0;
      const c = x >= bpp && y > 0 ? out[above + x - bpp]! : 0;
      const s = raw[source + x]!;
      let value: number;
      switch (filter) {
        case 0: value = s; break;
        case 1: value = s + a; break;
        case 2: value = s + b; break;
        case 3: value = s + ((a + b) >> 1); break;
        case 4: value = s + paeth(a, b, c); break;
        default: return undefined;
      }
      out[row + x] = value & 0xff;
    }
  }
  return out;
}

/** 按 `factor × factor` 一块取平均。边上不满一块的按实际那几个点平均。 */
function shrink(image: Pixels, factor: number): Pixels {
  const { width, height, channels, data } = image;
  const outWidth = Math.ceil(width / factor), outHeight = Math.ceil(height / factor);
  const out = new Uint8Array(outWidth * outHeight * channels);
  const sums = new Float64Array(outWidth * channels);
  for (let oy = 0; oy < outHeight; oy += 1) {
    sums.fill(0);
    const top = oy * factor, bottom = Math.min(height, top + factor);
    for (let y = top; y < bottom; y += 1) {
      const row = y * width * channels;
      for (let x = 0; x < width; x += 1) {
        const target = Math.floor(x / factor) * channels, from = row + x * channels;
        for (let k = 0; k < channels; k += 1) sums[target + k]! += data[from + k]!;
      }
    }
    for (let ox = 0; ox < outWidth; ox += 1) {
      const count = (Math.min(width, (ox + 1) * factor) - ox * factor) * (bottom - top);
      for (let k = 0; k < channels; k += 1) {
        out[(oy * outWidth + ox) * channels + k] = Math.round(sums[ox * channels + k]! / count);
      }
    }
  }
  return { ...image, width: outWidth, height: outHeight, data: out };
}

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  if (crcTable === undefined) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.byteLength);
  for (let at = 0; at < 4; at += 1) out[4 + at] = type.charCodeAt(at);
  out.set(data, 8);
  view.setUint32(8 + data.byteLength, crc32(out.subarray(4, 8 + data.byteLength)));
  return out;
}

/** 每行一律 Paeth 过滤：截图里大片同色和渐变，它压得最稳。 */
async function encodePng(image: Pixels): Promise<Uint8Array | undefined> {
  const { width, height, colorType, channels, data } = image;
  const stride = width * channels;
  const filtered = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const row = y * stride, target = y * (stride + 1);
    filtered[target] = 4;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? data[row + x - channels]! : 0;
      const b = y > 0 ? data[row - stride + x]! : 0;
      const c = x >= channels && y > 0 ? data[row - stride + x - channels]! : 0;
      filtered[target + 1 + x] = (data[row + x]! - paeth(a, b, c)) & 0xff;
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, colorType, 0, 0, 0], 8);
  const compressed = await transform(new CompressionStream("deflate"), [filtered]);
  if (compressed === undefined) return undefined;
  const parts = [Uint8Array.from(SIGNATURE), chunk("IHDR", header), chunk("IDAT", compressed), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let filled = 0;
  for (const part of parts) {
    out.set(part, filled);
    filled += part.byteLength;
  }
  return out;
}
