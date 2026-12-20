import { decodeMetadata } from "./metadata";

// Images with EXIF found in this page, by URL
const images = new Map();

// Check of each image URL, so that an image is not downloaded for every scan
const checks = new Map();

// URLs of the CSS images (e.g. backgrounds) that this page has loaded
const cssImages = new Set();

// Files loaded by CSS that can't have EXIF: fonts, stylesheets and drawings
const NOT_A_PHOTO = /\.(woff2?|ttf|otf|eot|css|svg|gif|ico|cur)$/i;

/**
 * Check an image that has finished loading
 */
export async function checkImage(image) {
  const isTrackingPixel = image.naturalWidth === 1 && image.naturalHeight === 1;
  if (!image.complete || isTrackingPixel) return;

  // With a srcset the browser displays currentSrc, often a resized copy without
  // EXIF, while src is the original. So src goes first.
  const { src, currentSrc } = image;
  if (src && (await checkUrl(src))) return;
  if (currentSrc && currentSrc !== src) await checkUrl(currentSrc);
}

/**
 * @returns a promise of whether the image has EXIF
 */
function checkUrl(url) {
  if (!checks.has(url)) {
    const check = readMetadata(url).then((metadata) => {
      // ignore an older check if the image was checked again meanwhile
      if (metadata && checks.get(url) === check) {
        images.set(url, { url, metadata });
        updateIconNotification();
      }
      return Boolean(metadata);
    });
    checks.set(url, check);
  }
  return checks.get(url);
}

/**
 * @returns the metadata, or null without EXIF or if the image can't be read
 */
async function readMetadata(url) {
  try {
    const response = await fetch(url).catch(() => null);
    if (response) {
      if (!response.ok) return null;
      const metadata = EXIF.readFromBinaryFile(await response.arrayBuffer());
      return metadata && !isEmpty(metadata) ? decodeMetadata(metadata) : null;
    }

    // Other sites have to allow the page to read their images. If they don't,
    // the background can, but has to download the image again.
    if (new URL(url).origin === document.location.origin) return null;
    return await chrome.runtime.sendMessage({ command: "readMetadata", url });
  } catch (e) {
    return null; // e.g. a corrupt file
  }
}

/**
 * Check the images inside a node, or the node itself
 */
export function scanImages(node = document) {
  if (node.nodeName === "IMG") checkImage(node);
  else if (node.querySelectorAll) {
    node.querySelectorAll("img").forEach(checkImage);
  }
}

function checkCssImage(url) {
  if (!/^https?:/i.test(url)) return;
  if (NOT_A_PHOTO.test(new URL(url).pathname)) return;
  cssImages.add(url);
  checkUrl(url);
}

/**
 * Check the images that CSS has loaded. The browser reports them as they load,
 * whichever element, pseudo-element or state (e.g. hover) they are for.
 */
export function onResources(list, observer, options) {
  for (const { initiatorType, name } of list.getEntries()) {
    if (initiatorType === "css") checkCssImage(name);
  }
  // The browser keeps only the first 250 or so files loaded before this script
  if (options?.droppedEntriesCount) scanBackgrounds();
}

/**
 * Check the background images of all elements. Slower than onResources.
 */
function scanBackgrounds() {
  for (const element of document.querySelectorAll("body, body *")) {
    const { backgroundImage } = window.getComputedStyle(element);
    for (const [, url] of backgroundImage.matchAll(/url\("?(.*?)"?\)/g)) {
      checkCssImage(url);
    }
  }
}

/**
 * Check all images again, except those already found to have EXIF
 */
export function rescanImages() {
  for (const url of checks.keys()) {
    if (!images.has(url)) checks.delete(url);
  }
  scanImages();
  cssImages.forEach(checkUrl);
}

/**
 * Send message to background to update notification count
 */
export function updateIconNotification() {
  chrome.runtime.sendMessage({ count: String(images.size) });
}

export function hasGPSMetadata(metadata) {
  return (
    metadata.hasOwnProperty("GPSAltitude") ||
    metadata.hasOwnProperty("GPSAltitudeRef") ||
    metadata.hasOwnProperty("GPSDateStamp") ||
    metadata.hasOwnProperty("GPSImgDirection") ||
    metadata.hasOwnProperty("GPSImgDirectionRef") ||
    metadata.hasOwnProperty("GPSInfoIFDPointer") ||
    metadata.hasOwnProperty("GPSLatitude") ||
    metadata.hasOwnProperty("GPSLatitudeRef") ||
    metadata.hasOwnProperty("GPSLongitude") ||
    metadata.hasOwnProperty("GPSLongitudeRef") ||
    metadata.hasOwnProperty("GPSTimeStamp") ||
    metadata.hasOwnProperty("GPSPosition")
  );
}

export function hasCameraMetadata(metadata) {
  return metadata.hasOwnProperty("Make") || metadata.hasOwnProperty("Model");
}

export function hasDateMetadata(metadata) {
  return (
    metadata.hasOwnProperty("DateTime") ||
    metadata.hasOwnProperty("DateTimeDigitized") ||
    metadata.hasOwnProperty("DateTimeOriginal")
  );
}

export function hasCopyrightMetadata(metadata) {
  return metadata.hasOwnProperty("Copyright");
}

export function isEmpty(obj) {
  return Object.keys(obj).length === 0 && obj.constructor === Object;
}

/**
 * Get requests for images from popup
 */
export function onMessage(request, sender, sendResponse) {
  if (request.command === "rescan") {
    rescanImages();
  } else {
    scanImages();
  }
  sendResponse([...images.values()]);
}

export function onLoad(event) {
  if (event.target.nodeName === "IMG") checkImage(event.target);
}

export function onMutation(mutations) {
  for (const { addedNodes } of mutations) addedNodes.forEach(scanImages);
}

chrome.runtime.onMessage.addListener(onMessage);

// Fires for every image as it loads: while scrolling, when added by the page,
// or when its src changes. Load events don't bubble, so capture them.
document.addEventListener("load", onLoad, true);

// Images that had already loaded when the page added them
new MutationObserver(onMutation).observe(document.documentElement, {
  childList: true,
  subtree: true,
});

// Includes the files that loaded before this script
new PerformanceObserver(onResources).observe({
  type: "resource",
  buffered: true,
});

// Going back to a page can restore it without running this script again, but
// the count on the icon is gone by then
window.addEventListener("pageshow", (event) => {
  if (event.persisted) updateIconNotification();
});

// Images that loaded before this script
scanImages();
