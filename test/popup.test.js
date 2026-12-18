const chai = require("chai");
const expect = chai.expect;
const jsdom = require("jsdom");
const { JSDOM } = jsdom;

const chrome = require("sinon-chrome/extensions");

const fs = require("fs");
const html = fs.readFileSync("./src/popup/popup.html").toString();
const { window } = new JSDOM(html);
const realSetInterval = global.setInterval;

const gpsExif = {
  GPSLatitude: [37, 30, 0],
  GPSLatitudeRef: "S",
  GPSLongitude: [23, 45, 0],
  GPSLongitudeRef: "E",
};

let popup;
let intervals;
let maps;
let markers;

// minimal stand-in for the Leaflet global
const leaflet = {
  map: (id) => ({
    setView(center, zoom) {
      maps.push({ id, center, zoom });
      return this;
    },
  }),
  tileLayer: () => ({ addTo() {} }),
  circleMarker: (position) => ({
    addTo() {
      markers.push(position);
    },
  }),
};

describe("popup.js ", () => {
  before(() => {
    global.chrome = chrome;
    global.window = window;
    global.document = window.document;
    global.L = leaflet;
    global.setInterval = (callback, ms) => {
      intervals.push({ callback, ms });
    };
    intervals = [];
    popup = require("../src/popup/popup");
  });

  beforeEach(() => {
    chrome.flush();
    intervals = [];
    maps = [];
    markers = [];
    document.querySelectorAll(".card").forEach((card) => card.remove());
  });

  describe("getFilename ", () => {
    it("should return the last part of the URL", () => {
      const url = "https://www.google.com/test/test.jpg";
      expect(popup.getFilename(url)).to.equal("test.jpg");
    });

    it("should drop the query string", () => {
      const url = "https://www.google.com/test/test.jpg?size=large";
      expect(popup.getFilename(url)).to.equal("test.jpg");
    });
  });

  describe("addMap ", () => {
    it("should not create a map without GPS data", () => {
      popup.addMap("imgurl", {});
      expect(maps).to.be.empty;
    });

    it("should ignore incomplete GPS data", () => {
      popup.addMap("imgurl", { GPSLongitude: [23, 45, 0] });
      popup.addMap("imgurl", { ...gpsExif, GPSLatitude: [null, 0 / 0, 0] });
      expect(maps).to.be.empty;
    });

    it("should show a map with a marker at the GPS position", () => {
      const card = popup.createCardNode("imgurl", gpsExif);
      document.getElementById("images").appendChild(card);

      popup.addMap("imgurl", gpsExif);

      expect(maps).to.deep.equal([
        { id: `map-${btoa("imgurl")}`, center: [-37.5, 23.75], zoom: 13 },
      ]);
      expect(markers).to.deep.equal([[-37.5, 23.75]]);
      expect(card.querySelector(".map").style.display).to.equal("block");
    });
  });

  describe("createCardNode ", () => {
    it("should create a card with the image and its metadata", () => {
      const url = "https://www.google.com/test/test.jpg";
      const card = popup.createCardNode(url, { Make: "Canon", Orientation: 1 });
      const texts = (selector) =>
        Array.from(card.querySelectorAll(selector), (e) => e.textContent);

      expect(card.id).to.equal(btoa(url));
      expect(card.querySelector("img").src).to.equal(url);
      expect(texts(".filename, .domain")).to.deep.equal([
        "test.jpg",
        "www.google.com",
      ]);
      expect(texts(".highlights > *")).to.deep.equal(["Camera", "Canon"]);
      expect(texts(".fields > *")).to.deep.equal([
        "Make",
        "Canon",
        "Orientation",
        "1",
      ]);
      expect(card.querySelector(".badge")).to.equal(null);
    });

    it("should show HTML in metadata and URLs as text", () => {
      const html = '<img src="x" onerror="alert(1)">';
      const url = `https://example.com/a.jpg#"><b>`;
      const card = popup.createCardNode(url, { UserComment: html });

      expect(card.querySelectorAll("img")).to.have.lengthOf(1);
      expect(card.querySelector("b")).to.equal(null);
      expect(card.textContent).to.include(html);
    });
  });

  describe("convertDMSToDD ", () => {
    it("should convert degrees to decimal", () => {
      expect(popup.convertDMSToDD(33, 0, 0, "N")).to.equal(33);
      expect(popup.convertDMSToDD(33, 30, 36, "E")).to.be.closeTo(33.51, 1e-9);
    });

    it("should be negative for south and west", () => {
      expect(popup.convertDMSToDD(33, 30, 0, "S")).to.equal(-33.5);
      expect(popup.convertDMSToDD(33, 30, 0, "W")).to.equal(-33.5);
    });
  });

  describe("getDomain ", () => {
    it("should extract domain", () => {
      const url = "https://www.google.com/test/route?test=param";
      expect(popup.getDomain(url)).to.equal("www.google.com");
    });
  });

  describe("getImageId ", () => {
    it("should encode base64", () => {
      expect(popup.getImageId("test")).to.equal("dGVzdA==");
    });
  });

  describe("onScan ", () => {
    it("should request images from the active tab and show them", () => {
      const url = "https://example.com/on-scan.jpg";
      chrome.tabs.query.yields([{ id: 7 }]);
      chrome.tabs.sendMessage.yields([{ url, metadata: {} }]);

      popup.onScan();

      expect(chrome.tabs.query.firstCall.args[0]).to.deep.equal({
        active: true,
        currentWindow: true,
      });
      expect(chrome.tabs.sendMessage.firstCall.args.slice(0, 2)).to.deep.equal([
        7,
        { command: "fetchImages" },
      ]);
      expect(document.getElementById(btoa(url))).to.not.equal(null);
    });
  });

  describe("unavailable page ", () => {
    it("should explain that the page can't be checked", () => {
      chrome.tabs.query.yields([{ id: 7 }]);
      chrome.tabs.sendMessage.yields(undefined);
      chrome.runtime.lastError = { message: "Receiving end does not exist." };
      popup.onScan();
      delete chrome.runtime.lastError;
      expect(document.getElementById("empty").textContent).to.include(
        "This page can't be checked"
      );
    });
  });

  describe("appendCard ", () => {
    it("should add the card to the page", () => {
      const url = "https://www.google.com/test/route?test=param";
      popup.appendCard(url, {});
      const card = document.getElementById(btoa(url));
      expect(card.parentNode.id).to.equal("images");
    });
  });

  describe("appendImages ", () => {
    it("should add one card per new URL and update the count", () => {
      popup.updateCount();
      const count = document.getElementById("count");
      const initial = Number(count.innerHTML);
      const a = { url: "https://example.com/append-a.jpg", metadata: {} };
      const b = { url: "https://example.com/append-b.jpg", metadata: {} };

      popup.appendImages([a, b, a]);
      popup.appendImages([a]);

      expect(document.querySelectorAll(".card")).to.have.lengthOf(2);
      expect(Number(count.innerHTML)).to.equal(initial + 2);
      expect(document.getElementById("empty").hidden).to.be.true;
    });

    it("should ignore a missing response", () => {
      popup.appendImages(undefined);
      expect(document.querySelectorAll(".card")).to.have.lengthOf(0);
    });
  });

  describe("updateCount ", () => {
    it("should replace the displayed count", () => {
      const count = document.getElementById("count");
      count.innerHTML = "stale";
      popup.updateCount();
      expect(count.innerHTML).to.match(/^\d+$/);
    });
  });

  describe("watcher ", () => {
    it("should scan immediately and then every 2 seconds", () => {
      chrome.tabs.query.yields([{ id: 7 }]);
      popup.watcher();
      expect(chrome.tabs.sendMessage.args.map((args) => args[1])).to.deep.equal([
        { command: "rescan" },
      ]);
      expect(intervals).to.deep.equal([{ callback: popup.onScan, ms: 2000 }]);
    });
  });

  after(() => {
    chrome.flush();
    global.setInterval = realSetInterval;
    delete global.chrome;
    delete global.L;
  });
});
