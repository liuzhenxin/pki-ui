function zipHeader(size: number) {
  const bytes = new Uint8Array(size);
  return { bytes, view: new DataView(bytes.buffer) };
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Store the small certificate files in a ZIP without changing their bytes. */
export async function createIssuedZip(files: Record<string, Blob>) {
  const entries = Object.entries(files);
  const local: BlobPart[] = [];
  const central: BlobPart[] = [];
  let offset = 0;
  let centralSize = 0;
  for (const [name, blob] of entries) {
    const filename = new TextEncoder().encode(name);
    const data = new Uint8Array(await blob.arrayBuffer());
    const crc = crc32(data);
    const header = zipHeader(30);
    header.view.setUint32(0, 0x04034b50, true);
    header.view.setUint16(4, 20, true);
    header.view.setUint16(12, 33, true);
    header.view.setUint32(14, crc, true);
    header.view.setUint32(18, data.length, true);
    header.view.setUint32(22, data.length, true);
    header.view.setUint16(26, filename.length, true);
    local.push(header.bytes, filename, data);

    const directory = zipHeader(46);
    directory.view.setUint32(0, 0x02014b50, true);
    directory.view.setUint16(4, 20, true);
    directory.bytes.set(header.bytes.subarray(4, 30), 6);
    directory.view.setUint32(42, offset, true);
    central.push(directory.bytes, filename);
    centralSize += directory.bytes.length + filename.length;
    offset += header.bytes.length + filename.length + data.length;
  }
  const end = zipHeader(22);
  end.view.setUint32(0, 0x06054b50, true);
  end.view.setUint16(8, entries.length, true);
  end.view.setUint16(10, entries.length, true);
  end.view.setUint32(12, centralSize, true);
  end.view.setUint32(16, offset, true);
  return new Blob([...local, ...central, end.bytes], { type: 'application/zip' });
}
