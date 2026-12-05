const assert = require("node:assert/strict");

// Read the central directory independently, then follow its offsets to both stored members.
function unpack(bytes) {
  const zip = Buffer.from(bytes);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  assert.equal(start + zip.readUInt32LE(end + 12), end);
  let cursor = start;
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(cursor), 0x02014b50);
    const size = zip.readUInt32LE(cursor + 24);
    const nameSize = zip.readUInt16LE(cursor + 28);
    const name = zip.toString("utf8", cursor + 46, cursor + 46 + nameSize);
    const local = zip.readUInt32LE(cursor + 42);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    assert.equal(zip.readUInt16LE(local + 8), 0);
    assert.equal(zip.readUInt32LE(local + 18), size);
    assert.equal(zip.readUInt16LE(local + 26), nameSize);
    assert.equal(zip.toString("utf8", local + 30, local + 30 + nameSize), name);
    const startData = local + 30 + nameSize + zip.readUInt16LE(local + 28);
    const data = zip.subarray(startData, startData + size);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    assert.equal((crc ^ 0xffffffff) >>> 0, zip.readUInt32LE(cursor + 16));
    assert.equal(zip.readUInt32LE(local + 14), zip.readUInt32LE(cursor + 16));
    files[name] = data.toString("utf8");
    cursor += 46 + nameSize + zip.readUInt16LE(cursor + 30) + zip.readUInt16LE(cursor + 32);
  }
  assert.equal(cursor, end);
  return files;
}

module.exports = unpack;
