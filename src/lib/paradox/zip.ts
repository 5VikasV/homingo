const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++)
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Standard ZIP stored entries: no runtime dependency or executable archive code. */
export function storedZip(
  files: ReadonlyMap<string, string | Uint8Array>,
): Uint8Array<ArrayBuffer> {
  if (!files.size || files.size > 2048)
    throw new Error("The passport has an unsupported file count.");
  const entries = [...files].map(([name, content]) => {
    if (
      !name ||
      name.length > 240 ||
      name.startsWith("/") ||
      name.includes("\\") ||
      name.split("/").some((part) => !part || part === "." || part === "..")
    )
      throw new Error("The passport contains an unsafe file path.");
    const filename = encoder.encode(name);
    const bytes =
      typeof content === "string" ? encoder.encode(content) : content;
    return { filename, bytes, crc: crc32(bytes), offset: 0 };
  });
  const localLength = entries.reduce(
    (size, entry) => size + 30 + entry.filename.length + entry.bytes.length,
    0,
  );
  const centralLength = entries.reduce(
    (size, entry) => size + 46 + entry.filename.length,
    0,
  );
  const length = localLength + centralLength + 22;
  if (length > 64 * 1024 * 1024)
    throw new Error(
      "The passport exceeds its 64 MB export allowance. Save a smaller investigation.",
    );
  const output = new Uint8Array(length);
  const view = new DataView(output.buffer);
  let offset = 0;
  const u16 = (at: number, value: number) => view.setUint16(at, value, true);
  const u32 = (at: number, value: number) => view.setUint32(at, value, true);
  for (const entry of entries) {
    entry.offset = offset;
    u32(offset, 0x04034b50);
    u16(offset + 4, 20);
    u16(offset + 6, 0x800);
    u16(offset + 12, 0x21);
    u32(offset + 14, entry.crc);
    u32(offset + 18, entry.bytes.length);
    u32(offset + 22, entry.bytes.length);
    u16(offset + 26, entry.filename.length);
    output.set(entry.filename, offset + 30);
    output.set(entry.bytes, offset + 30 + entry.filename.length);
    offset += 30 + entry.filename.length + entry.bytes.length;
  }
  for (const entry of entries) {
    u32(offset, 0x02014b50);
    u16(offset + 4, 20);
    u16(offset + 6, 20);
    u16(offset + 8, 0x800);
    u16(offset + 14, 0x21);
    u32(offset + 16, entry.crc);
    u32(offset + 20, entry.bytes.length);
    u32(offset + 24, entry.bytes.length);
    u16(offset + 28, entry.filename.length);
    u32(offset + 42, entry.offset);
    output.set(entry.filename, offset + 46);
    offset += 46 + entry.filename.length;
  }
  u32(offset, 0x06054b50);
  u16(offset + 8, entries.length);
  u16(offset + 10, entries.length);
  u32(offset + 12, centralLength);
  u32(offset + 16, localLength);
  return output;
}
