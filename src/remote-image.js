import EXIF from "./libs/exif";
import { decodeMetadata } from "./metadata";

// EXIF is at the start of a JPEG, in a segment of 64 KB at most
const MAX_BYTES = 128 * 1024;

/**
 * Read the metadata of an image that the page is not allowed to read. Returns
 * only metadata, so that pages can't use the extension to read other sites.
 */
export async function readRemoteMetadata(url) {
  if (!/^https?:/i.test(url)) return null;

  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok || !response.body) return null;

  const start = await readStart(response.body);
  const metadata = EXIF.readFromBinaryFile(start.buffer);
  return metadata ? decodeMetadata(metadata) : null;
}

/**
 * Read up to MAX_BYTES and cancel the rest of the download
 */
async function readStart(body) {
  const reader = body.getReader();
  const bytes = new Uint8Array(MAX_BYTES);
  let length = 0;

  while (length < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value.subarray(0, MAX_BYTES - length);
    bytes.set(chunk, length);
    length += chunk.length;
  }
  reader.cancel().catch(() => {});

  return bytes.slice(0, length);
}
