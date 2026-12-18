// internal pointers and data that only matter to EXIF parsers
const HIDDEN = [
  "ExifIFDPointer",
  "GPSInfoIFDPointer",
  "InteroperabilityIFDPointer",
  "thumbnail",
  "undefined",
];

export function formatDate(value, offset) {
  const match = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d(:\d\d)?)/.exec(value || "");
  if (!match || match[1] === "0000") return "";
  const date = `${match[1]}-${match[2]}-${match[3]} ${match[4]}`;
  return offset ? `${date} (UTC${offset})` : date;
}

export function formatExposure(seconds) {
  if (!(seconds > 0)) return "";
  return seconds < 0.5
    ? `1/${Math.round(1 / seconds)} s`
    : `${round(seconds)} s`;
}

export function formatValue(value) {
  if (value === null) return "unknown";
  if (typeof value === "number") return String(round(value, 6));
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(formatValue).join(", ");
  return JSON.stringify(value);
}

/**
 * Split names like "DateTimeOriginal" or "GPSLatitudeRef" into words
 */
export function formatLabel(key) {
  return key
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/**
 * The facts worth seeing first, as [label, value] pairs
 */
export function getHighlights(exif, coordinates) {
  const settings = [
    formatExposure(exif.ExposureTime),
    exif.FNumber > 0 && `f/${round(exif.FNumber, 1)}`,
    exif.ISOSpeedRatings && `ISO ${formatValue(exif.ISOSpeedRatings)}`,
    exif.FocalLength > 0 && `${round(exif.FocalLength, 1)} mm`,
  ];
  const comment = String(exif.UserComment || "");

  return [
    ["Taken", getDate(exif)],
    ["Camera", getCamera(exif)],
    ["Lens", exif.LensModel || exif["MakerNote LensModel"]],
    ["Settings", settings.filter(Boolean).join(" · ")],
    ["Title", exif.XPTitle],
    ["Author", exif.Artist || exif.XPAuthor],
    ["Copyright", exif.Copyright],
    ["Owner", exif.CameraOwnerName || exif["MakerNote OwnerName"]],
    ["Camera serial", exif.BodySerialNumber || exif["MakerNote SerialNumber"]],
    ["Lens serial", exif.LensSerialNumber],
    ["Software", exif.Software],
    ["Description", exif.ImageDescription || exif.XPSubject],
    ["Comment", /^\(.*\)$/.test(comment) ? exif.XPComment : comment || exif.XPComment],
    ["Keywords", exif.XPKeywords],
    ["Location", coordinates && coordinates.map((c) => c.toFixed(5)).join(", ")],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => [label, formatValue(value)]);
}

/**
 * Every field as [label, value] pairs, without internal and empty ones
 */
export function getAllFields(exif) {
  return Object.keys(exif)
    .filter((key) => !HIDDEN.includes(key))
    .map((key) => [formatLabel(key), formatValue(exif[key])])
    .filter(([, value]) => value && value.trim());
}

function getDate(exif) {
  return (
    formatDate(exif.DateTimeOriginal, exif.OffsetTimeOriginal) ||
    formatDate(exif.DateTimeDigitized, exif.OffsetTimeDigitized) ||
    formatDate(exif.DateTime, exif.OffsetTime)
  );
}

// many models already start with the make, like "Canon EOS R6"
function getCamera({ Make, Model }) {
  if (!Make || !Model) return Model || Make;
  const brand = String(Make).split(" ")[0].toLowerCase();
  return String(Model).toLowerCase().startsWith(brand)
    ? Model
    : `${Make} ${Model}`;
}

function round(value, digits = 2) {
  return Number(Number(value).toFixed(digits));
}
