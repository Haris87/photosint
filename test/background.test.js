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

  describe("badge ", () => {
    it("should show the count only on the tab that sent it", () => {
      const badges = [];
      chrome.action = {
        setBadgeBackgroundColor() {},
        setBadgeText: ({ tabId, text }) => badges.push([tabId, text]),
      };

      chrome.runtime.onMessage.dispatch({ count: "3" }, { tab: { id: 1 } });
      chrome.runtime.onMessage.dispatch({ count: "12" }, { tab: { id: 2 } });
      chrome.runtime.onMessage.dispatch({ count: "0" }, { tab: { id: 1 } });
      delete chrome.action;

      expect(badges).to.deep.equal([
        [1, "3"],
        [2, "9+"],
        [1, ""],
      ]);
    });
  });

  after(() => {
    chrome.flush();
    delete global.chrome;
  });
});
