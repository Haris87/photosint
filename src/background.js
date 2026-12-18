import { readRemoteMetadata } from "./remote-image";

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

/**
 * Show the count on the icon of one tab. Chrome removes it when the tab
 * navigates to another page.
 */
function showNotificationOnIcon(tabId, count) {
  let text = count > 0 ? String(count) : "";
  if (count > 9) text = "9+";

  chrome.action.setBadgeBackgroundColor({ color: "#7a3a75" });
  chrome.action.setBadgeText({ tabId, text }, () => {
    void chrome.runtime.lastError; // the tab may have been closed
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

function onMessage(request, sender, sendResponse) {
  if (request.command === "readMetadata") {
    readRemoteMetadata(request.url)
      .catch(() => null)
      .then(sendResponse);
    return true; // the response is sent later
  }

  showNotificationOnIcon(sender.tab.id, request.count);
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
