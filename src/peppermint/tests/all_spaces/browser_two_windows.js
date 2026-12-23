/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Windows that share their spaces each hold a copy of every tab. The copy in
// the window that did not use the tab keeps an old time and address.

const PAGE = "https://example.org/?shared";

async function withSecondWindow(task) {
  const before = new Set(allSpaceTabs(window));
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "https://example.com/?front"
  );
  const win = await BrowserTestUtils.openNewBrowserWindow();
  await win.gZenWorkspaces.promiseInitialized;
  let copy;
  await TestUtils.waitForCondition(() => {
    copy = win.gZenWindowSync.getItemFromWindow(win, tab.id);
    return copy && allSpaceTabs(win).includes(copy);
  }, "The second window has a copy of the tab");
  await SimpleTest.promiseFocus(window);
  try {
    await task(tab, copy);
  } finally {
    await BrowserTestUtils.closeWindow(win);
    // The second window's first tab was copied here too.
    for (const left of allSpaceTabs(window)) {
      if (!before.has(left) && !left.closing) {
        BrowserTestUtils.removeTab(left);
      }
    }
    await clearRecords("archive");
  }
}

add_task(async function test_a_tab_used_in_one_window_is_not_archived() {
  await withSecondWindow(async (tab, copy) => {
    freshenAllTabs();
    copy._lastAccessed = Date.now() - 100 * HOUR;
    Assert.equal(await archiveIdleTabs(72), 0, "It was used in this window");
    Assert.ok(tab.isConnected && !tab.closing, "The tab stays");

    tab._lastAccessed = Date.now() - 100 * HOUR;
    Assert.equal(await archiveIdleTabs(72), 1, "Idle in both, archived once");
    Assert.equal((await listRecords("archive")).length, 1, "In one record");
    await TestUtils.waitForCondition(
      () => !tab.isConnected && !copy.isConnected,
      "It is closed in both windows"
    );
  });
});

add_task(async function test_tab_search_lists_a_shared_tab_once() {
  await withSecondWindow(async () => {
    Assert.deepEqual(await tabSearchResults("% shared"), [PAGE], "Listed once");
    await leaveTabSearch();
  });
});
