/**
 * A ZIP archive written as a stream, with no compression ("store" mode), for issue #697's Download all: each file is read from R2 chunk by chunk and written on, so a clip of several GB is never
 * held in memory (a Worker has 128 MB) and the work per byte is one pass of CRC-32. Pure: it takes entries with a known size and a way to open their bytes, so the tests can run it without R2.
 *
 * Layout, entry by entry: a local header (general-purpose flag bit 3: the CRC and sizes follow the data), the name, the data, a data descriptor; then the central directory and the end record.
 * An entry of 4 GiB or more gets the ZIP64 extra field and 8-byte sizes, and the archive gets the ZIP64 end records when its directory or its entry count overflows the classic fields,
 * so any unzip that reads ZIP64 opens it. The size of the whole archive is known before the first byte (`zipLength`), so the response can state its Content-Length.
 */
export type ZipEntry = {
  /** The entry's path in the archive: already cleaned and unique (`zipName`). Written as UTF-8. */
  name: string;
  /** The exact length of the data; the stream errors if the data is longer or shorter. */
  size: number;
  /** The data, opened only when it is this entry's turn, and read to its end before the next entry opens. */
  open: () => Promise<ReadableStream<Uint8Array>>;
};
export type ZipOptions = {
  /** The time stored on every entry; default now. */
  modified?: Date;
  /** Sizes and offsets from here on need ZIP64 (default 0xFFFFFFFF, the classic limit). Lowered only by the tests, to cover ZIP64 with small data. */
  limit?: number;
  /** Called when the archive breaks after it has started: its reader only sees a download that fails. */
  onBroken?: () => void;
};

const CLASSIC = 0xffffffff, utf8 = new TextEncoder();
const LOCAL = 0x04034b50, DESCRIPTOR = 0x08074b50, CENTRAL = 0x02014b50, END = 0x06054b50, END64 = 0x06064b50, LOCATOR64 = 0x07064b50;
const FLAGS = 0x0808; // bit 3: the sizes follow the data; bit 11: the name is UTF-8

// CRC-32 (IEEE), slicing by 8: about eight times faster than one byte at a time in V8, which keeps a GB of data to a second or two of CPU.
const TABLE = (() => {
  const table = new Uint32Array(8 * 256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  for (let n = 0; n < 256; n++) { let c = table[n]; for (let k = 1; k < 8; k++) { c = table[c & 255] ^ (c >>> 8); table[k * 256 + n] = c >>> 0; } }
  return table;
})();
/** The CRC-32 of `bytes` continued from `crc` (0 to start). */
export function crc32(crc: number, bytes: Uint8Array): number {
  let c = ~crc, at = 0;
  const end = bytes.length - (bytes.length % 8);
  while (at < end) {
    const one = (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) ^ c, two = bytes[at + 4] | (bytes[at + 5] << 8) | (bytes[at + 6] << 16) | (bytes[at + 7] << 24);
    c = TABLE[1792 + (one & 255)] ^ TABLE[1536 + ((one >>> 8) & 255)] ^ TABLE[1280 + ((one >>> 16) & 255)] ^ TABLE[1024 + (one >>> 24)] ^ TABLE[768 + (two & 255)] ^ TABLE[512 + ((two >>> 8) & 255)] ^ TABLE[256 + ((two >>> 16) & 255)] ^ TABLE[two >>> 24];
    at += 8;
  }
  while (at < bytes.length) c = TABLE[(c ^ bytes[at++]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

/** A little-endian writer over a fixed-size buffer. */
class Out {
  readonly bytes: Uint8Array; private view: DataView; private at = 0;
  constructor(size: number) { this.bytes = new Uint8Array(size); this.view = new DataView(this.bytes.buffer); }
  u16(value: number) { this.view.setUint16(this.at, value, true); this.at += 2; return this; }
  u32(value: number) { this.view.setUint32(this.at, value, true); this.at += 4; return this; }
  u64(value: number) { this.view.setBigUint64(this.at, BigInt(value), true); this.at += 8; return this; }
  raw(value: Uint8Array) { this.bytes.set(value, this.at); this.at += value.length; return this; }
}

/** MS-DOS time and date, as the format stores them (local time of the Worker, which is UTC). */
const dosTime = (date: Date) => ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
const dosDate = (date: Date) => ((Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;

type Placed = { entry: ZipEntry; name: Uint8Array; offset: number; wide: boolean };
const localLength = (placed: { name: Uint8Array; wide: boolean }) => 30 + placed.name.length + (placed.wide ? 20 : 0);
const descriptorLength = (wide: boolean) => (wide ? 24 : 16);
const centralExtra = (placed: Placed, limit: number) => (placed.wide ? 16 : 0) + (placed.offset >= limit ? 8 : 0);
const centralLength = (placed: Placed, limit: number) => { const extra = centralExtra(placed, limit); return 46 + placed.name.length + (extra ? 4 + extra : 0); };

/** Where each entry starts, and how long the directory and end records are: one layout for `zipLength` and for the stream, so they cannot disagree. */
function layout(entries: readonly ZipEntry[], limit: number) {
  let offset = 0;
  const placed: Placed[] = entries.map(entry => {
    const item: Placed = { entry, name: utf8.encode(entry.name), offset, wide: entry.size >= limit };
    offset += localLength(item) + entry.size + descriptorLength(item.wide);
    return item;
  });
  const directoryOffset = offset, directorySize = placed.reduce((total, item) => total + centralLength(item, limit), 0);
  const wideEnd = placed.length >= 0xffff || directoryOffset >= limit || directorySize >= limit;
  return { placed, directoryOffset, directorySize, wideEnd, total: directoryOffset + directorySize + (wideEnd ? 56 + 20 : 0) + 22 };
}

/** The exact number of bytes `zipStream` writes for these entries. */
export const zipLength = (entries: readonly ZipEntry[], options: ZipOptions = {}) => layout(entries, options.limit ?? CLASSIC).total;

function localHeader(item: Placed, time: Date): Uint8Array {
  const out = new Out(localLength(item));
  out.u32(LOCAL).u16(item.wide ? 45 : 20).u16(FLAGS).u16(0).u16(dosTime(time)).u16(dosDate(time)).u32(0).u32(item.wide ? CLASSIC : 0).u32(item.wide ? CLASSIC : 0).u16(item.name.length).u16(item.wide ? 20 : 0).raw(item.name);
  if (item.wide) out.u16(1).u16(16).u64(0).u64(0);
  return out.bytes;
}
function descriptor(crc: number, size: number, wide: boolean): Uint8Array {
  const out = new Out(descriptorLength(wide)).u32(DESCRIPTOR).u32(crc);
  return (wide ? out.u64(size).u64(size) : out.u32(size).u32(size)).bytes;
}
function centralRecord(item: Placed, crc: number, time: Date, limit: number): Uint8Array {
  const extra = centralExtra(item, limit), size = item.entry.size, offsetWide = item.offset >= limit, out = new Out(centralLength(item, limit));
  out.u32(CENTRAL).u16(item.wide || offsetWide ? 45 : 20).u16(item.wide || offsetWide ? 45 : 20).u16(FLAGS).u16(0).u16(dosTime(time)).u16(dosDate(time)).u32(crc)
    .u32(item.wide ? CLASSIC : size).u32(item.wide ? CLASSIC : size).u16(item.name.length).u16(extra ? 4 + extra : 0).u16(0).u16(0).u16(0).u32(0).u32(offsetWide ? CLASSIC : item.offset).raw(item.name);
  if (extra) { out.u16(1).u16(extra); if (item.wide) out.u64(size).u64(size); if (offsetWide) out.u64(item.offset); }
  return out.bytes;
}
function endRecords(count: number, directoryOffset: number, directorySize: number, wide: boolean): Uint8Array {
  const out = new Out((wide ? 56 + 20 : 0) + 22);
  if (wide) out.u32(END64).u64(44).u16(45).u16(45).u32(0).u32(0).u64(count).u64(count).u64(directorySize).u64(directoryOffset).u32(LOCATOR64).u32(0).u64(directoryOffset + directorySize).u32(1);
  return out.u32(END).u16(0).u16(0).u16(wide ? 0xffff : count).u16(wide ? 0xffff : count).u32(wide ? CLASSIC : directorySize).u32(wide ? CLASSIC : directoryOffset).u16(0).bytes;
}

async function* chunks(entries: readonly ZipEntry[], options: ZipOptions): AsyncGenerator<Uint8Array> {
  const time = options.modified ?? new Date(), limit = options.limit ?? CLASSIC, plan = layout(entries, limit), records: Uint8Array[] = [];
  for (const item of plan.placed) {
    yield localHeader(item, time);
    const reader = (await item.entry.open()).getReader();
    let crc = 0, sent = 0, finished = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        sent += value.byteLength;
        if (sent > item.entry.size) throw new Error("A file is longer than when the ZIP was planned.");
        crc = crc32(crc, value);
        yield value;
      }
      if (sent !== item.entry.size) throw new Error("A file is shorter than when the ZIP was planned.");
      finished = true;
    } finally { if (!finished) await reader.cancel().catch(() => undefined); }
    yield descriptor(crc, item.entry.size, item.wide);
    records.push(centralRecord(item, crc, time, limit));
  }
  for (const record of records) yield record;
  yield endRecords(plan.placed.length, plan.directoryOffset, plan.directorySize, plan.wideEnd);
}

/** The archive as a byte stream; pulling it reads one entry's data at a time. It errors (the download breaks) rather than write an archive that disagrees with its own sizes. */
export function zipStream(entries: readonly ZipEntry[], options: ZipOptions = {}): ReadableStream<Uint8Array> {
  const iterator = chunks(entries, options);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try { const next = await iterator.next(); if (next.done) controller.close(); else controller.enqueue(next.value); } catch (error) { options.onBroken?.(); controller.error(error); }
    },
    async cancel() { await iterator.return(undefined).catch(() => undefined); },
  });
}

/** A text file as an entry. */
export function zipText(name: string, text: string): ZipEntry {
  const bytes = utf8.encode(text);
  return { name, size: bytes.byteLength, open: async () => new ReadableStream<Uint8Array>({ start(controller) { if (bytes.byteLength) controller.enqueue(bytes); controller.close(); } }) };
}

/**
 * A safe, unique entry name: no folders, no characters a file system refuses, at most 150 characters; a name used before gets " (2)", " (3)" before its extension, so duplicates keep both files.
 * `taken` holds the lower-cased names used so far (the caller keeps one set for the archive).
 */
export function zipName(wanted: string, taken: Set<string>): string {
  let name = wanted.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  if (!name) name = "file";
  const dot = name.lastIndexOf("."), ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "", stem = (ext ? name.slice(0, dot) : name).slice(0, 150 - ext.length);
  let candidate = stem + ext;
  for (let copy = 2; taken.has(candidate.toLowerCase()); copy++) candidate = `${stem} (${copy})${ext}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}
