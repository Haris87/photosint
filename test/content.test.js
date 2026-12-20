const chai = require("chai");
const expect = chai.expect;
const jsdom = require("jsdom");
const { JSDOM } = jsdom;

const chrome = require("sinon-chrome/extensions");

const fs = require("fs");
const html = fs.readFileSync("./test/test.html").toString();
const { window } = new JSDOM(html);
let content;

describe("content.js ", () => {
  before(() => {
    global.chrome = chrome;
    global.window = window;
    global.document = window.document;
    global.MutationObserver = class {
      constructor(callback) {}
      disconnect() {}
      observe(element, initObject) {}
    };
    global.PerformanceObserver = global.MutationObserver;
    content = require("../src/content");
  });

  beforeEach(() => {
    chrome.flush();
  });

  describe("isEmpty ", () => {
    it("should be true", () => {
      expect(content.isEmpty({})).to.be.true;
    });

    it("should be false when there is metadata", () => {
      expect(content.isEmpty({ Make: "Canon" })).to.be.false;
    });
  });

  describe("onMessage ", () => {
    let files;
    let downloads;
    let blocked;
    const realFetch = global.fetch;

    // send a message, wait for the checks and return the images found so far
    const send = async (command) => {
      content.onMessage({ command }, {}, () => {});
      await new Promise((resolve) => setTimeout(resolve));
      let found;
      content.onMessage({ command: "fetchImages" }, {}, (i) => (found = i));
      return found;
    };

    const addImageElement = (src) => {
      const image = document.createElement("img");
      Object.defineProperty(image, "complete", { value: true });
      image.src = src;
      document.body.appendChild(image);
      return image;
    };

    before(() => {
      files = {};
      downloads = [];
      blocked = [];
      global.fetch = async (url) => {
        downloads.push(url);
        if (blocked.includes(url)) throw new TypeError("Failed to fetch");
        return { ok: url in files, arrayBuffer: async () => url };
      };
      global.EXIF = { readFromBinaryFile: (url) => files[url] };
    });

    it("should check images again only on rescan", async () => {
      const url = "https://example.com/retry.jpg";
      addImageElement(url);
      expect(await send("rescan")).to.deep.equal([]);

      files[url] = { Make: "Canon" };
      expect(await send("fetchImages")).to.deep.equal([]);
      expect(downloads).to.deep.equal([url]);

      const found = [{ url, metadata: { Make: "Canon" } }];
      expect(await send("rescan")).to.deep.equal(found);
      expect(await send("rescan")).to.deep.equal(found);
      expect(downloads).to.deep.equal([url, url]);
    });

    it("should not reuse metadata when the src of an image changes", async () => {
      const [first, second] = ["first", "second"].map(
        (name) => `https://example.com/${name}.jpg`
      );
      files[first] = { Make: "Nikon" };
      files[second] = { Make: "Sony" };

      const image = addImageElement(first);
      await send("fetchImages");
      image.src = second;
      const found = await send("fetchImages");

      expect(found.find((i) => i.url === first).metadata.Make).to.equal("Nikon");
      expect(found.find((i) => i.url === second).metadata.Make).to.equal("Sony");
    });

    it("should check images when they finish loading", async () => {
      const url = "https://example.com/lazy.jpg";
      files[url] = { Make: "Canon" };
      const image = document.createElement("img");
      let complete = false;
      Object.defineProperty(image, "complete", { get: () => complete });
      image.src = url;
      document.body.appendChild(image);

      await send("fetchImages");
      expect(downloads).to.not.include(url);

      complete = true;
      chrome.runtime.sendMessage.resetHistory();
      image.dispatchEvent(new window.Event("load"));
      await new Promise((resolve) => setTimeout(resolve));
      expect(downloads).to.include(url);
      expect(chrome.runtime.sendMessage.calledOnce).to.be.true;
    });

    it("should check loaded images inside added nodes", () => {
      const image = addImageElement("https://example.com/added.jpg");
      const wrapper = document.createElement("div");
      wrapper.append("text", image);
      content.onMutation([{ addedNodes: [wrapper, document.createTextNode("")] }]);
      expect(downloads).to.include("https://example.com/added.jpg");
    });

    it("should ask the background for images the page can't read", async () => {
      const url = "https://other.example/blocked.jpg";
      const request = { command: "readMetadata", url };
      blocked.push(url);
      chrome.runtime.sendMessage.withArgs(request).resolves({ Make: "Leica" });
      addImageElement(url);

      const found = await send("fetchImages");
      expect(found.find((i) => i.url === url).metadata).to.deep.equal({
        Make: "Leica",
      });
    });

    after(() => {
      global.fetch = realFetch;
    });

    it("should check the original before the displayed size", async () => {
      const add = (name) => {
        const image = addImageElement(`https://example.com/${name}.jpg`);
        const currentSrc = `https://example.com/${name}-small.webp`;
        Object.defineProperty(image, "currentSrc", { value: currentSrc });
        return [image.src, currentSrc];
      };
      const [original, resized] = add("original");
      const [placeholder, displayed] = add("placeholder");
      files[original] = { Make: "Canon" };
      files[displayed] = { Make: "Nikon" };

      const found = (await send("fetchImages")).map((i) => i.url);
      expect(found).to.include.members([original, displayed]);
      expect(found).to.not.include(placeholder);
      expect(downloads).to.not.include(resized);
    });

    describe("CSS images ", () => {
      const load = (entries, options) =>
        content.onResources({ getEntries: () => entries }, {}, options);

      it("should check images loaded by CSS, also on rescan", async () => {
        const url = "https://example.com/background.jpg?w=1";
        load([{ initiatorType: "css", name: url }]);
        expect((await send("fetchImages")).map((i) => i.url)).to.not.include(url);

        files[url] = { Make: "Canon" };
        expect((await send("rescan")).map((i) => i.url)).to.include(url);
      });

      it("should ignore fonts and files not loaded by CSS", () => {
        const font = "https://example.com/font.woff2?v=1";
        const script = "https://example.com/script.js";
        load([
          { initiatorType: "css", name: font },
          { initiatorType: "script", name: script },
        ]);
        expect(downloads).to.not.include.members([font]);
        expect(downloads).to.not.include.members([script]);
      });

      it("should look for backgrounds if the browser dropped entries", () => {
        const urls = ["one", "two"].map((n) => `https://example.com/${n}.jpg`);
        const element = document.createElement("div");
        element.style.backgroundImage = urls.map((u) => `url("${u}")`).join(", ");
        document.body.appendChild(element);

        load([], { droppedEntriesCount: 0 });
        expect(downloads).to.not.include(urls[0]);
        load([], { droppedEntriesCount: 5 });
        expect(downloads).to.include.members(urls);
      });
    });

    it("should skip tracking pixels", () => {
      const image = addImageElement("https://example.com/pixel.gif");
      Object.defineProperty(image, "naturalWidth", { value: 1 });
      Object.defineProperty(image, "naturalHeight", { value: 1 });
      content.scanImages();
      expect(downloads).to.not.include("https://example.com/pixel.gif");
    });
  });

  after(() => {
    delete global.EXIF;
    delete global.PerformanceObserver;
    chrome.flush();
    delete global.chrome;
  });
});
