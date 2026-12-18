const chai = require("chai");
const expect = chai.expect;

const chrome = require("sinon-chrome/extensions");

describe("background.js ", () => {
  before(() => {
    chrome.flush();
    global.chrome = chrome;
    require("../src/background");
  });

  describe("reverse image search ", () => {
    it("should open every search engine with the encoded image URL", () => {
      const srcUrl = "https://example.com/image.jpg?width=10&sig=a+b";
      const encoded = encodeURIComponent(srcUrl);

      chrome.contextMenus.onClicked.dispatch({
        menuItemId: "reverse-image-search",
        srcUrl,
      });

      const urls = chrome.tabs.create.args.map(([options]) => options.url);
      expect(urls).to.have.members([
        `https://www.bing.com/images/search?view=detailv2&iss=sbi&form=SBIVSP&sbisrc=UrlPaste&q=imgurl:${encoded}`,
        `https://lens.google.com/uploadbyurl?url=${encoded}`,
      ]);
    });
  });

  after(() => {
    chrome.flush();
    delete global.chrome;
  });
});
