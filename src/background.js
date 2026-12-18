const state = {};
let currentTab;

function reverseImageSearchGoogle(info, tab) {
  chrome.tabs.create({
    url:
      "https://lens.google.com/uploadbyurl?url=" +
      encodeURIComponent(info.srcUrl),
  });
}

function reverseImageSearchBing(info, tab) {
  chrome.tabs.create({
    url:
      "https://www.bing.com/images/search?view=detailv2&iss=sbi&form=SBIVSP&sbisrc=UrlPaste&q=imgurl:" +
      encodeURIComponent(info.srcUrl),
  });
}

function reverseImageSearchAll(info, tab) {
  reverseImageSearchBing(info, tab);
  reverseImageSearchGoogle(info, tab);
}

function showNotificationOnIcon(count) {
  let text = count > 0 ? String(count) : "";
  if (count > 9) text = "9+";

  chrome.action.setBadgeBackgroundColor({ color: "#00acce" }, () => {
    chrome.action.setBadgeText({ text: text });
  });
}

function showNotification() {
  const opt = {
    iconUrl: "icons/icon_128.png",
    type: "basic",
    title: "Images with GPS found",
    message: "Images with GPS found - message",
    priority: 1,
  };
  chrome.notifications.create("notify1", opt, function () {
    console.log("created!");
  });
}

function onClicked(info, tab) {
  if (info.menuItemId == "reverse-image-search") {
    reverseImageSearchAll(info, tab);
  }
}

function onActivated(activeInfo) {
  const tabCount = state[activeInfo.tabId] || 0;
  // console.log("change tab", activeInfo.tabId);
  // console.log("state", state);
  // console.log("new count", tabCount);
  showNotificationOnIcon(tabCount);
  return true;
}

function onMessage(request, sender, sendResponse) {
  // console.log(
  //   sender.tab
  //     ? "from a content script:" + sender.tab.url
  //     : "from the extension"
  // );

  state[sender.tab.id] = request.count;

  showNotificationOnIcon(request.count);
  sendResponse(request.count);
}

function onInstalled() {
  // console.log("installed");
  chrome.contextMenus.create({
    id: "reverse-image-search",
    title: "Reverse image search (Google, Bing)",
    contexts: ["image"],
    // onclick: reverseImageSearchAll,
  });

  // showNotification();
}

chrome.runtime.onInstalled.addListener(onInstalled);
chrome.runtime.onMessage.addListener(onMessage);
chrome.contextMenus.onClicked.addListener(onClicked);
chrome.tabs.onActivated.addListener(onActivated);
