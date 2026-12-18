import { getAllFields, getHighlights } from "./format";

const urls = [];
let locations = 0;

/**
 * Create an element. Children are added as text, never parsed as HTML, because
 * metadata and URLs come from untrusted pages.
 */
function createElement(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const name in attributes) {
    element.setAttribute(name, attributes[name]);
  }
  element.append(...children);
  return element;
}

function createLink(href, className, text) {
  const attributes = { href, target: "_blank", rel: "noreferrer" };
  return createElement("a", { ...attributes, class: className }, text);
}

function createFields(fields, className) {
  const list = createElement("dl", { class: className });
  for (const [label, value] of fields) {
    list.append(
      createElement("dt", {}, label),
      createElement("dd", {}, value)
    );
  }
  return list;
}

function createCopyButton(exif) {
  const button = createElement("button", { type: "button" }, "Copy metadata");
  button.addEventListener("click", () => {
    navigator.clipboard
      .writeText(JSON.stringify(exif, null, 2))
      .then(() => "Copied")
      .catch(() => "Copy failed")
      .then((result) => {
        button.textContent = result;
        setTimeout(() => (button.textContent = "Copy metadata"), 1500);
      });
  });
  return button;
}

export function createCardNode(imgUrl, exif) {
  const coordinates = getCoordinates(exif);
  const filename = getFilename(imgUrl) || "Untitled image";
  const highlights = getHighlights(exif, coordinates);
  const fields = getAllFields(exif);

  const thumbnail = createLink(imgUrl, "thumbnail", "");
  const image = createElement("img", { src: imgUrl, alt: "" });
  image.addEventListener("error", () => image.remove());
  thumbnail.setAttribute("aria-label", `Open ${filename}`);
  thumbnail.append(image);

  const title = createElement(
    "div",
    { class: "title" },
    createLink(imgUrl, "filename", filename),
    createElement("div", { class: "domain" }, getDomain(imgUrl))
  );
  title.firstChild.setAttribute("title", filename);
  if (coordinates) {
    title.append(createElement("span", { class: "badge" }, "Has location"));
  }

  const actions = createElement("div", { class: "actions" });
  if (coordinates) {
    const [lat, long] = coordinates;
    actions.append(
      createLink(
        `https://www.openstreetmap.org/?mlat=${lat}&mlon=${long}#map=16/${lat}/${long}`,
        "button",
        "Open map"
      )
    );
  }
  actions.append(createCopyButton(exif));

  return createElement(
    "article",
    { class: "card", id: getImageId(imgUrl) },
    createElement("header", {}, thumbnail, title),
    createFields(highlights, "highlights"),
    createElement("div", { class: "map", id: `map-${getImageId(imgUrl)}` }),
    createElement(
      "details",
      {},
      createElement("summary", {}, `All metadata (${fields.length})`),
      createFields(fields, "fields")
    ),
    actions
  );
}

/**
 * @returns [latitude, longitude] in decimal degrees, or null
 */
export function getCoordinates(exif) {
  const { GPSLatitude, GPSLongitude } = exif;
  if (!Array.isArray(GPSLatitude) || !Array.isArray(GPSLongitude)) return null;

  const coordinates = [
    convertDMSToDD(...GPSLatitude.slice(0, 3), exif.GPSLatitudeRef),
    convertDMSToDD(...GPSLongitude.slice(0, 3), exif.GPSLongitudeRef),
  ];
  return coordinates.every(Number.isFinite) ? coordinates : null;
}

export function addMap(imgUrl, exif) {
  const coordinates = getCoordinates(exif);
  if (!coordinates) return;

  const id = `map-${getImageId(imgUrl)}`;
  document.getElementById(id).style.display = "block";

  const map = L.map(id, { scrollWheelZoom: false }).setView(coordinates, 13);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors',
  }).addTo(map);
  L.circleMarker(coordinates, {
    radius: 8,
    color: "#fff",
    weight: 3,
    fillColor: "#d6336c",
    fillOpacity: 1,
  }).addTo(map);
}

export function convertDMSToDD(degrees, minutes, seconds, direction) {
  var dd = degrees + minutes / 60 + seconds / (60 * 60);

  if (direction == "S" || direction == "W") {
    dd = dd * -1;
  } // Don't do anything for N or E
  return dd;
}

export function getDomain(url) {
  let hostname;
  if (url.indexOf("://") > -1) {
    hostname = url.split("/")[2];
  } else {
    hostname = url.split("/")[0];
  }
  hostname = hostname.split(":")[0];
  hostname = hostname.split("?")[0];

  return hostname;
}

export function getFilename(url) {
  const last = url.split("/").pop().split("?")[0];
  try {
    return decodeURIComponent(last);
  } catch (e) {
    return last;
  }
}

export function getImageId(imgUrl) {
  return btoa(imgUrl);
}

export function appendCard(url, exif) {
  var card = createCardNode(url, exif);
  document.getElementById("images").appendChild(card);
  addMap(url, exif);
}

export function onScan(command = "fetchImages") {
  const request = { command };

  // Send message to content script (dom-watcher):
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    chrome.tabs.sendMessage(tabs[0].id, request, function (images) {
      // No content script: a page like chrome://, or one that was opened before
      // the extension was installed or updated
      if (chrome.runtime.lastError) showUnavailable();
      appendImages(images);
    });
  });
}

function showUnavailable() {
  document.querySelector("#empty h2").textContent = "This page can't be checked";
  document.querySelector("#empty p").textContent =
    "Reload the page and try again. Browser pages and the Chrome Web Store are not supported.";
}

export function appendImages(_images) {
  if (_images) {
    _images
      .filter((i) => {
        if (urls.indexOf(i.url) === -1) {
          urls.push(i.url);
          return i;
        }
      })
      .forEach((i) => {
        appendCard(i.url, i.metadata);
        if (getCoordinates(i.metadata)) locations++;
        updateCount();
      });
  }
}

export function updateCount() {
  document.getElementById("count").textContent = urls.length;
  document.getElementById("count-label").textContent =
    urls.length === 1 ? "photo with EXIF" : "photos with EXIF";
  document.getElementById("locations").textContent =
    locations > 0 ? `${locations} with location` : "";
  document.getElementById("empty").hidden = urls.length > 0;
}

/**
 * Runs every time the popup opens: check the page again, then look for updates
 * every 2 seconds
 */
//TODO: find more effective alternative
export function watcher() {
  onScan("rescan");
  setInterval(onScan, 2000);
}
watcher();
