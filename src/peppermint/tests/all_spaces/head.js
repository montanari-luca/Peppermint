/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

ChromeUtils.defineESModuleGetters(this, {
  OSKeyStoreTestUtils: "resource://testing-common/OSKeyStoreTestUtils.sys.mjs",
  UrlbarTestUtils: "resource://testing-common/UrlbarTestUtils.sys.mjs",
  ZenNotepadLock: "resource:///modules/zen/notepad/ZenNotepadLock.sys.mjs",
  ZenTabUnloader: "resource:///modules/zen/ZenTabUnloader.sys.mjs",
  ZenUnderpowered: "moz-src:///peppermint/underpowered/ZenUnderpowered.sys.mjs",
  allSpaceTabs: "moz-src:///peppermint/common/PeppermintTabs.sys.mjs",
  archiveIdleTabs:
    "moz-src:///peppermint/tab-archive/PeppermintTabArchive.sys.mjs",
  clearRecords:
    "moz-src:///peppermint/tab-archive/PeppermintTabArchiveStore.sys.mjs",
  listRecords:
    "moz-src:///peppermint/tab-archive/PeppermintTabArchiveStore.sys.mjs",
  lockNotes: "resource:///modules/zen/notepad/ZenNotepadStore.sys.mjs",
});

const HOUR = 60 * 60 * 1000;

function isUnloaded(tab) {
  return tab.hasAttribute("pending") && !tab.linkedPanel;
}

/** Every tab counts as just used, so only the ones a test ages are idle. */
function freshenAllTabs() {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    for (const tab of allSpaceTabs(win)) {
      if (!tab.selected) {
        tab._lastAccessed = Date.now();
      }
    }
  }
}

/**
 * Opens a page in a new space, goes back to the space that was on screen and
 * runs the task. The space and everything it opened are gone afterwards.
 *
 * @param {string} url
 * @param {function(MozTabbrowserTab, object): Promise<void>} task - Gets the
 *   tab and its space
 */
async function withTabInOtherSpace(url, task) {
  await gZenWorkspaces.promiseInitialized;
  const home = gZenWorkspaces.activeWorkspace;
  const before = new Set(allSpaceTabs(window));
  const space = await gZenWorkspaces.createAndSaveWorkspace("Elsewhere");
  await gZenWorkspaces.changeWorkspaceWithID(space.uuid);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
  await gZenWorkspaces.changeWorkspaceWithID(home);
  await TestUtils.waitForCondition(
    () => !tab.hasAttribute("busy") && !tab.selected,
    "The page is loaded and off screen"
  );
  Assert.ok(!gBrowser.tabs.includes(tab), "The tab is in another space");
  try {
    await task(tab, space);
  } finally {
    await gZenWorkspaces.changeWorkspaceWithID(home);
    await gZenWorkspaces.removeWorkspace(space.uuid);
    for (const left of allSpaceTabs(window)) {
      if (!before.has(left) && !left.closing) {
        BrowserTestUtils.removeTab(left);
      }
    }
  }
}

async function tabSearchResults(value) {
  await UrlbarTestUtils.promiseAutocompleteResultPopup({
    window,
    waitForFocus,
    value,
  });
  const urls = [];
  for (let i = 0; i < UrlbarTestUtils.getResultCount(window); i++) {
    const { result } = await UrlbarTestUtils.getDetailsOfResultAt(window, i);
    urls.push(result.payload.url);
  }
  return urls;
}

async function leaveTabSearch() {
  await UrlbarTestUtils.promisePopupClose(window);
  gURLBar.searchMode = null;
  gURLBar.handleRevert();
}
