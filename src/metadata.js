// Canon MakerNote tags worth showing, see https://exiftool.org/TagNames/Canon.html
const CANON_TAGS = {
  0x0007: { name: "FirmwareVersion", read: readText },
  0x0008: { name: "FileNumber", read: readUint32 },
  0x0009: { name: "OwnerName", read: readText },
  0x000c: { name: "SerialNumber", read: readUint32 },
  0x0028: { name: "ImageUniqueID", read: readHex },
  // the first 4 bytes are the length of the block
  0x0038: { name: "BatteryType", read: (bytes) => readText(bytes.slice(4)) },
  0x0095: { name: "LensModel", read: readText },
  0x0096: { name: "InternalSerialNumber", read: readText },
};

// stored like UserComment: a character code followed by the text
const CODED_TEXTS = ["UserComment", "GPSProcessingMethod", "GPSAreaInformation"];

// size in bytes of each TIFF value type
const TYPE_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8 };

/**
 * Decode all texts and the MakerNote, and remove blank fields
 */
export function decodeMetadata(metadata) {
  const decoded = {};

  for (const key in metadata) {
    const value = metadata[key];

    if (CODED_TEXTS.includes(key) && Array.isArray(value)) {
      decoded[key] = decodeUserComment(value);
    } else if (key.startsWith("XP") && Array.isArray(value)) {
      const bytes = Uint8Array.from(value);
      const text = new TextDecoder("utf-16le").decode(bytes);
      const trimmed = text.replace(/\0/g, "").trim();
      if (trimmed) decoded[key] = trimmed;
    } else if (key === "MakerNote" && Array.isArray(value)) {
      const tags = decodeMakerNote(value, metadata.Make);
      if (Object.keys(tags).length > 0) {
        for (const name in tags) decoded[`MakerNote ${name}`] = tags[name];
      } else {
        decoded[key] = `(${value.length} bytes, not decoded)`;
      }
    } else if (typeof value === "string") {
      // cameras pad text, or fill unused fields, with null bytes and spaces
      const text = decodeByteString(value).replace(/\0/g, "").trim();
      if (text) decoded[key] = text;
    } else {
      decoded[key] = value;
    }
  }

  return decoded;
}

/**
 * UserComment is an 8 byte character code followed by the text
 */
export function decodeUserComment(values) {
  const bytes = Uint8Array.from(values);
  const code = String.fromCharCode(...bytes.slice(0, 8)).replace(/\0+$/, "");
  const hasCode = ["", "ASCII", "UNICODE", "JIS"].includes(code);
  const content = hasCode ? bytes.slice(8) : bytes;

  if (content.every((byte) => byte === 0 || byte === 0x20)) return "(empty)";
  if (code === "JIS") return `(${values.length} bytes, not decoded)`;

  const text = code === "UNICODE" ? decodeUtf16(content) : decodeText(content);
  const trimmed = text.replace(/\0+$/, "").trim();

  // some cameras store binary data here
  return /[\x00-\x08\x0e-\x1f]/.test(trimmed)
    ? `(${values.length} bytes, not decoded)`
    : trimmed;
}

/**
 * Only Canon is supported, every manufacturer has its own format
 */
export function decodeMakerNote(values, make) {
  if (!/^canon/i.test(make || "")) return {};
  return decodeCanonMakerNote(Uint8Array.from(values));
}

/**
 * Canon stores a TIFF directory, with value offsets relative to the start of
 * the original file's TIFF header instead of the MakerNote
 */
function decodeCanonMakerNote(bytes) {
  const tags = {};
  if (bytes.length < 14) return tags;

  const view = new DataView(bytes.buffer);
  const footer = bytes.length - 8;
  const byteOrder = view.getUint32(footer);
  const littleEndian = byteOrder !== 0x4d4d002a;
  const hasFooter = byteOrder === 0x49492a00 || !littleEndian;

  const count = view.getUint16(0, littleEndian);
  const directoryEnd = 2 + count * 12 + 4;
  if (directoryEnd > bytes.length) return tags;

  const entries = [];
  for (let i = 0; i < count; i++) {
    const start = 2 + i * 12;
    const size = TYPE_SIZES[view.getUint16(start + 2, littleEndian)] || 0;
    entries.push({
      tag: view.getUint16(start, littleEndian),
      length: size * view.getUint32(start + 4, littleEndian),
      inlineStart: start + 8,
      offset: view.getUint32(start + 8, littleEndian),
    });
  }

  // The footer holds the original position of the MakerNote. Without it,
  // assume the first value is stored right after the directory.
  const offsets = entries.filter((e) => e.length > 4).map((e) => e.offset);
  const base = hasFooter
    ? view.getUint32(footer + 4, littleEndian)
    : Math.min(...offsets) - directoryEnd;

  for (const { tag, length, inlineStart, offset } of entries) {
    const known = CANON_TAGS[tag];
    const start = length > 4 ? offset - base : inlineStart;
    if (!known || !length || start < 0 || start + length > bytes.length) {
      continue;
    }

    const value = known.read(bytes.slice(start, start + length), littleEndian);
    if (value) tags[known.name] = value;
  }

  return tags;
}

function readText(bytes) {
  const end = bytes.indexOf(0);
  return decodeText(end === -1 ? bytes : bytes.slice(0, end)).trim();
}

function readUint32(bytes, littleEndian) {
  if (bytes.length !== 4) return undefined;
  return new DataView(bytes.buffer).getUint32(0, littleEndian);
}

function readHex(bytes) {
  if (bytes.every((byte) => byte === 0)) return undefined;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * exif.js turns every byte of a text into one character, which breaks all
 * letters that take more than one byte in UTF-8
 */
function decodeByteString(value) {
  const bytes = Uint8Array.from(value, (char) => char.charCodeAt(0));
  return decodeText(bytes);
}

function decodeText(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * The byte order is not stored, so find which half of each character looks
 * like the high byte: it is small for most alphabets
 */
function decodeUtf16(bytes) {
  let even = 0;
  let odd = 0;
  bytes.forEach((byte, i) => {
    if (byte < 0x20) i % 2 ? odd++ : even++;
  });
  const bigEndian =
    (bytes[0] === 0xfe && bytes[1] === 0xff) ||
    (!(bytes[0] === 0xff && bytes[1] === 0xfe) && even > odd);

  return new TextDecoder(bigEndian ? "utf-16be" : "utf-16le").decode(bytes);
}
