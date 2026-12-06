/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

add_task(function test_island_ids_and_eligibility() {
  Assert.ok(isIslandId("peppermint-island-1-2"), "Island ids are recognised");
  Assert.ok(!isIslandId("1700000000000-42"), "Native ids are not islands");

  const fake = (attrs = {}) => ({
    isConnected: true,
    closing: false,
    pinned: false,
    group: null,
    splitView: null,
    hasAttribute: name => !!attrs[name],
    getAttribute: name => attrs[name] ?? null,
  });
  Assert.ok(canFormIsland(fake(), fake()), "Two plain tabs can");
  Assert.ok(!canFormIsland(null, fake()), "No opener, no island");
  Assert.ok(
    !canFormIsland({ ...fake(), pinned: true }, fake()),
    "A pinned opener never forms one"
  );
  Assert.ok(
    !canFormIsland(fake({ "zen-essential": "true" }), fake()),
    "An essential opener never forms one"
  );
  Assert.ok(
    !canFormIsland(fake(), fake({ "zen-glance-tab": "true" })),
    "Glance tabs are left alone"
  );
  Assert.ok(
    !canFormIsland(
      fake({ "zen-workspace-id": "a" }),
      fake({ "zen-workspace-id": "b" })
    ),
    "Tabs of different spaces are not joined"
  );
  Assert.ok(
    !canFormIsland({ ...fake(), group: {} }, fake()),
    "An opener already in a group is left alone"
  );
});

add_task(async function test_opening_from_a_tab_forms_an_island() {
  const opener = await openPlainTab();
  const child = await openTab(opener);

  const island = await waitForIsland(child);
  Assert.equal(opener.group, island, "The opener is in the island");
  Assert.equal(island.tabs.length, 2, "The island holds both tabs");
  Assert.ok(!island.saveOnWindowClose, "Islands are not saved on close");

  const second = await openTab(opener);
  await TestUtils.waitForCondition(
    () => second.group == island,
    "A further child joins the same island"
  );
  Assert.equal(island.tabs.length, 3, "The island holds three tabs");

  BrowserTestUtils.removeTab(second);
  BrowserTestUtils.removeTab(child);
  await TestUtils.waitForCondition(
    () => !opener.group,
    "An island left with one tab dissolves"
  );
  BrowserTestUtils.removeTab(opener);
});

add_task(async function test_unrelated_tabs_stay_ungrouped() {
  const first = await openPlainTab();
  const second = await openPlainTab();
  await new Promise(resolve => setTimeout(resolve, 100));
  Assert.ok(!islandOf(first) && !islandOf(second), "No island for new tabs");
  BrowserTestUtils.removeTab(second);
  BrowserTestUtils.removeTab(first);
});

add_task(async function test_pref_turns_islands_off() {
  await SpecialPowers.pushPrefEnv({
    set: [["peppermint.tabs.islands.enabled", false]],
  });
  const opener = await openPlainTab();
  const child = await openTab(opener);
  await new Promise(resolve => setTimeout(resolve, 100));
  Assert.ok(!islandOf(child), "No island while the pref is off");
  BrowserTestUtils.removeTab(child);
  BrowserTestUtils.removeTab(opener);
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_pinned_opener_forms_no_island() {
  const opener = await openPlainTab();
  gBrowser.pinTab(opener);
  const child = await openTab(opener);
  await new Promise(resolve => setTimeout(resolve, 100));
  Assert.ok(!islandOf(child), "A pinned opener does not form an island");
  BrowserTestUtils.removeTab(child);
  gBrowser.unpinTab(opener);
  BrowserTestUtils.removeTab(opener);
});

add_task(async function test_island_has_no_title_and_never_collapses() {
  const opener = await openPlainTab();
  const child = await openTab(opener);
  const island = await waitForIsland(child);

  const header = island.querySelector(":scope > .tab-group-label-container");
  Assert.ok(
    !header || window.getComputedStyle(header).display == "none",
    "The island shows no title"
  );
  Assert.notEqual(
    window.getComputedStyle(island).boxShadow,
    "none",
    "The colored border marks the island"
  );

  island.collapsed = true;
  await TestUtils.waitForCondition(
    () => !island.collapsed,
    "A collapsed island opens again"
  );

  BrowserTestUtils.removeTab(child);
  BrowserTestUtils.removeTab(opener);
});

add_task(async function test_context_menu_groups_selected_tabs_into_island() {
  const first = await openPlainTab();
  const second = await openPlainTab();
  const third = await openPlainTab();
  gBrowser.selectedTab = first;
  gBrowser.addToMultiSelectedTabs(second);
  gBrowser.addToMultiSelectedTabs(third);

  const menu = document.getElementById("tabContextMenu");
  const shown = BrowserTestUtils.waitForEvent(menu, "popupshown");
  EventUtils.synthesizeMouseAtCenter(second, { type: "contextmenu" });
  await shown;

  const item = document.getElementById("context_peppermintTabsToIsland");
  Assert.ok(item && !item.hidden, "The island item is shown");
  Assert.equal(
    JSON.parse(item.getAttribute("data-l10n-args")).tabCount,
    gBrowser.selectedTabs.length,
    "It counts the selected tabs"
  );

  const hidden = BrowserTestUtils.waitForEvent(menu, "popuphidden");
  menu.activateItem(item);
  await hidden;

  const island = await waitForIsland(first);
  Assert.equal(islandOf(second), island, "Second tab joined the island");
  Assert.equal(islandOf(third), island, "Third tab joined the island");

  gBrowser.clearMultiSelectedTabs();
  for (const tab of [first, second, third]) {
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function test_island_made_elsewhere_dissolves_with_one_tab() {
  const first = await openPlainTab();
  const second = await openPlainTab();
  const island = gBrowser.addTabGroup([first, second], {
    id: `peppermint-island-test-${Date.now()}`,
    insertBefore: first,
  });
  await TestUtils.waitForCondition(
    () => island.hasAttribute("peppermint-island-ready"),
    "An island that arrives full is ready to dissolve"
  );

  BrowserTestUtils.removeTab(second);
  await TestUtils.waitForCondition(
    () => !first.group,
    "It dissolves once a single tab is left"
  );
  BrowserTestUtils.removeTab(first);
});

async function openTabMenu(tab) {
  const menu = document.getElementById("tabContextMenu");
  // Tabs still slide into place after an island forms or a tab closes.
  await TestUtils.waitForCondition(() => {
    const { x, y, width, height } = tab.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return hit?.closest("tab") == tab;
  }, "the tab is under the pointer");
  const shown = BrowserTestUtils.waitForEvent(menu, "popupshown");
  EventUtils.synthesizeMouseAtCenter(tab, { type: "contextmenu" });
  await shown;
  return menu;
}

async function activate(menu, id) {
  const item = document.getElementById(id);
  Assert.ok(item && !item.hidden, `${id} is shown`);
  const hidden = BrowserTestUtils.waitForEvent(menu, "popuphidden");
  menu.activateItem(item);
  await hidden;
}

add_task(async function test_island_items_only_on_island_tabs() {
  const plain = await openPlainTab();
  const menu = await openTabMenu(plain);
  for (const id of [
    "context_peppermintUngroupIsland",
    "context_peppermintCloseIsland",
  ]) {
    Assert.ok(
      document.getElementById(id)?.hidden,
      `${id} is hidden outside islands`
    );
  }
  const hidden = BrowserTestUtils.waitForEvent(menu, "popuphidden");
  menu.hidePopup();
  await hidden;
  BrowserTestUtils.removeTab(plain);
});

add_task(async function test_ungroup_island_releases_the_tabs() {
  const opener = await openPlainTab();
  const child = await openTab(opener);
  await waitForIsland(child);

  const menu = await openTabMenu(child);
  await activate(menu, "context_peppermintUngroupIsland");

  await TestUtils.waitForCondition(
    () => !opener.group && !child.group,
    "Ungrouping releases both tabs"
  );
  Assert.ok(opener.isConnected && child.isConnected, "The tabs stay open");
  BrowserTestUtils.removeTab(child);
  BrowserTestUtils.removeTab(opener);
});

add_task(async function test_close_island_closes_its_tabs() {
  const opener = await openPlainTab();
  const child = await openTab(opener);
  await waitForIsland(child);

  const menu = await openTabMenu(opener);
  await activate(menu, "context_peppermintCloseIsland");

  await TestUtils.waitForCondition(
    () => !opener.isConnected && !child.isConnected,
    "Closing the island closes its tabs"
  );
});
