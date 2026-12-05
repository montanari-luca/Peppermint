/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const HOMEPAGE = "mint://homepage";

// Zen's selectEmptyTab does nothing while tests run, so it is replaced with
// one that records the call and selects the empty tab.
const calls = [];
const originalSelectEmptyTab = gZenWorkspaces.selectEmptyTab;
gZenWorkspaces.selectEmptyTab = target => {
  calls.push(target);
  gBrowser.selectedTab = gZenWorkspaces._emptyTab;
  return gZenWorkspaces._emptyTab;
};

registerCleanupFunction(() => {
  gZenWorkspaces.selectEmptyTab = originalSelectEmptyTab;
});

add_task(async function test_new_tab_shows_the_homepage_and_goes_away() {
  calls.length = 0;
  const tab = BrowserTestUtils.addTab(gBrowser, HOMEPAGE);
  gBrowser.selectedTab = tab;
  await TestUtils.waitForCondition(() => calls.length == 1, "homepage shown");
  is(calls[0], null, "the empty tab opens the usual way");
  await TestUtils.waitForCondition(
    () => !tab.isConnected || tab.closing,
    "the tab that asked for it closes"
  );
  is(gBrowser.selectedTab, gZenWorkspaces._emptyTab, "the empty tab is shown");
});

add_task(async function test_tab_with_a_page_stays() {
  const tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "https://example.com/"
  );
  calls.length = 0;
  BrowserTestUtils.startLoadingURIString(tab.linkedBrowser, HOMEPAGE);
  await TestUtils.waitForCondition(() => calls.length == 1, "homepage shown");
  ok(tab.isConnected && !tab.closing, "the tab with a page stays open");
  is(
    tab.linkedBrowser.currentURI.spec,
    "https://example.com/",
    "and keeps its page"
  );
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_homepage_address_as_homepage_does_not_loop() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.startup.homepage", HOMEPAGE]],
  });
  calls.length = 0;
  const tab = BrowserTestUtils.addTab(gBrowser, HOMEPAGE);
  gBrowser.selectedTab = tab;
  await TestUtils.waitForCondition(() => calls.length == 1, "homepage shown");
  is(calls[0], "about:blank", "a new empty tab would open blank");
  await TestUtils.waitForCondition(
    () => !tab.isConnected || tab.closing,
    "the tab that asked for it closes"
  );
  await SpecialPowers.popPrefEnv();
});
