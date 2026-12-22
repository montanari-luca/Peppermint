/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { COMMAND, PeppermintLastTab } = ChromeUtils.importESModule(
  "moz-src:///peppermint/last-tab/PeppermintLastTab.sys.mjs"
);
const { allSpaceTabs } = ChromeUtils.importESModule(
  "moz-src:///peppermint/common/PeppermintTabs.sys.mjs"
);

function openTab(name) {
  return BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    `https://example.com/?${name}`
  );
}

add_setup(async function () {
  await gZenWorkspaces.promiseInitialized;
  await SimpleTest.promiseFocus(window);
});

add_task(async function test_key_goes_back_and_forth() {
  const first = await openTab("first");
  const second = await openTab("second");
  // Opened, but never looked at.
  const background = BrowserTestUtils.addTab(
    gBrowser,
    "https://example.com/?background"
  );
  await BrowserTestUtils.browserLoaded(background.linkedBrowser);

  const key = document.getElementById("peppermint-last-tab");
  Assert.equal(key.getAttribute("command"), COMMAND, "The key is there");
  // The page sees the key first, so the switch comes a moment later.
  EventUtils.synthesizeKey("`", { ctrlKey: true });
  await TestUtils.waitForCondition(
    () => gBrowser.selectedTab == first,
    "The key goes to the last tab"
  );
  EventUtils.synthesizeKey("`", { ctrlKey: true });
  await TestUtils.waitForCondition(
    () => gBrowser.selectedTab == second,
    "And back again"
  );

  BrowserTestUtils.removeTab(first);
  Assert.notEqual(
    PeppermintLastTab.find(window),
    first,
    "A closed tab is not the last tab"
  );
  Assert.notEqual(
    PeppermintLastTab.find(window),
    background,
    "Nor is one that was never looked at"
  );
  BrowserTestUtils.removeTab(background);
  BrowserTestUtils.removeTab(second);
});

add_task(async function test_crosses_spaces() {
  const home = gZenWorkspaces.activeWorkspace;
  const before = new Set(allSpaceTabs(window));
  const here = await openTab("here");
  const other = await gZenWorkspaces.createAndSaveWorkspace("Last tab test");
  await gZenWorkspaces.changeWorkspaceWithID(other.uuid);
  const there = await openTab("there");

  Assert.ok(await PeppermintLastTab.go(window), "There is a tab to go to");
  Assert.equal(gBrowser.selectedTab, here, "The tab in the other space");
  Assert.equal(gZenWorkspaces.activeWorkspace, home, "The space follows it");

  await PeppermintLastTab.go(window);
  Assert.equal(gBrowser.selectedTab, there, "And back again");
  Assert.equal(gZenWorkspaces.activeWorkspace, other.uuid, "In its space");

  const presses = [1, 2, 3].map(() => PeppermintLastTab.go(window));
  Assert.deepEqual(
    await Promise.all(presses),
    [true, true, false],
    "Two quick presses count, more do not"
  );
  Assert.equal(gBrowser.selectedTab, there, "Two presses end at the start");
  Assert.equal(gZenWorkspaces.activeWorkspace, other.uuid, "In its space");

  await gZenWorkspaces.changeWorkspaceWithID(home);
  await gZenWorkspaces.removeWorkspace(other.uuid);
  // The new space came with a tab of its own.
  for (const tab of allSpaceTabs(window)) {
    if (!before.has(tab) && !tab.closing) {
      BrowserTestUtils.removeTab(tab);
    }
  }
});

add_task(async function test_skips_panes_on_screen() {
  const before = await openTab("before");
  const left = await openTab("left");
  const right = await openTab("right");
  const activated = BrowserTestUtils.waitForEvent(
    window,
    "ZenViewSplitter:SplitViewActivated"
  );
  gZenViewSplitter.splitTabs([left, right], "vsep");
  await activated;
  await TestUtils.waitForTick();
  try {
    gBrowser.selectedTab = left;
    gBrowser.selectedTab = right;
    Assert.equal(
      PeppermintLastTab.find(window),
      before,
      "The other pane is already on screen"
    );
  } finally {
    gZenViewSplitter.unsplitCurrentView();
    for (const tab of [before, left, right]) {
      BrowserTestUtils.removeTab(tab);
    }
  }
});

add_task(async function test_nothing_to_go_to() {
  // Private, so that no tabs are synced from the first window.
  const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  const selected = win.gBrowser.selectedTab;
  Assert.ok(!(await PeppermintLastTab.go(win)), "A new window has no last tab");
  Assert.equal(win.gBrowser.selectedTab, selected, "The tab stays");
  await BrowserTestUtils.closeWindow(win);
});
