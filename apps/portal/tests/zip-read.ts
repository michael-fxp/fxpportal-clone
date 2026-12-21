import assert from "node:assert/strict";

/** Test helper (issue #697): an independent ZIP reader. It walks an archive the way an unzip tool does (end record, central directory, local header, data, data descriptor), ZIP64 included, and fails on any disagreement. */
const MAX = 0xffffffff;

export type ZipRead = { name: string; data: Uint8Array; crc: number; flags: number; method: number; wide: boolean; descriptorSize: number };
/** Reads the archive from its end, as unzip does, and checks the local record and data descriptor of each entry against the central directory. */
export function readZip(bytes: Uint8Array): { entries: ZipRead[]; wideEnd: boolean } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.byteLength - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, "the end record is the last 22 bytes");
  assert.equal(view.getUint16(end + 20, true), 0, "no archive comment");
  let count = view.getUint16(end + 10, true), directoryOffset = view.getUint32(end + 16, true), directorySize = view.getUint32(end + 12, true);
  const wideEnd = count === 0xffff || directoryOffset === MAX || directorySize === MAX;
  if (wideEnd) {
    assert.equal(view.getUint32(end - 20, true), 0x07064b50, "the ZIP64 locator sits before the end record");
    const record = Number(view.getBigUint64(end - 20 + 8, true));
    assert.equal(view.getUint32(record, true), 0x06064b50, "the locator points at the ZIP64 end record");
    count = Number(view.getBigUint64(record + 32, true)); directorySize = Number(view.getBigUint64(record + 40, true)); directoryOffset = Number(view.getBigUint64(record + 48, true));
    assert.equal(record + 56 + 20 + 22, bytes.byteLength, "ZIP64 end record, locator and end record close the archive");
  }
  assert.equal(directoryOffset + directorySize + (wideEnd ? 56 + 20 : 0) + 22, bytes.byteLength, "the directory ends where the end records begin");
  const entries: ZipRead[] = [];
  let at = directoryOffset;
  for (let index = 0; index < count; index++) {
    assert.equal(view.getUint32(at, true), 0x02014b50, "a central record");
    const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true), crc = view.getUint32(at + 16, true);
    let compressed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true), extraLength = view.getUint16(at + 30, true), commentLength = view.getUint16(at + 32, true);
    let offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    let wide = false;
    if (extraLength) {
      let extra = at + 46 + nameLength;
      const stop = extra + extraLength;
      while (extra < stop) {
        const id = view.getUint16(extra, true), length = view.getUint16(extra + 2, true);
        if (id === 1) {
          let field = extra + 4;
          if (size === MAX) { size = Number(view.getBigUint64(field, true)); field += 8; wide = true; }
          if (compressed === MAX) { compressed = Number(view.getBigUint64(field, true)); field += 8; }
          if (offset === MAX) { offset = Number(view.getBigUint64(field, true)); field += 8; }
          assert.equal(field, extra + 4 + length, "the ZIP64 field holds exactly what the record marks");
        }
        extra += 4 + length;
      }
    }
    assert.equal(compressed, size, "stored, not compressed");
    assert.equal(view.getUint32(offset, true), 0x04034b50, "the local header is where the directory says");
    const localName = view.getUint16(offset + 26, true), localExtra = view.getUint16(offset + 28, true), start = offset + 30 + localName + localExtra;
    assert.equal(new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + localName)), name, "the same name in the local header");
    assert.equal(view.getUint32(offset + 14, true), 0, "the CRC is not known up front: it follows the data");
    const data = bytes.subarray(start, start + size), after = start + size;
    assert.equal(view.getUint32(after, true), 0x08074b50, "a data descriptor follows the data");
    assert.equal(view.getUint32(after + 4, true), crc, "the descriptor's CRC is the directory's");
    const descriptorSize = wide ? 24 : 16;
    assert.equal(wide ? Number(view.getBigUint64(after + 8, true)) : view.getUint32(after + 8, true), size, "the descriptor's size");
    entries.push({ name, data, crc, flags, method, wide, descriptorSize });
    at += 46 + nameLength + extraLength + commentLength;
  }
  assert.equal(at, directoryOffset + directorySize, "the central records fill the directory exactly");
  return { entries, wideEnd };
}
