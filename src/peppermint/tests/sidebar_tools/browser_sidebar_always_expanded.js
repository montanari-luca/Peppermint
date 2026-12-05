/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const EXPANDED_PREF = "zen.view.sidebar-expanded";

add_task(async function test_sidebar_cannot_collapse() {
  ok(Services.prefs.prefIsLocked(EXPANDED_PREF), "the pref is locked");
  ok(Services.prefs.getBoolPref(EXPANDED_PREF), "the sidebar is expanded");
  is(
    document.documentElement.getAttribute("zen-sidebar-expanded"),
    "true",
    "the window draws it expanded"
  );
  for (const id of [
    "zen-expand-sidebar-button",
    "cmd_zenToggleSidebar",
    "zen-toggle-sidebar",
  ]) {
    ok(!document.getElementById(id), `${id} is gone`);
  }
});

add_task(async function test_layout_picker_has_no_collapsed_option() {
  const tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:preferences#zenSidebarLayout"
  );
  const layouts = await SpecialPowers.spawn(
    tab.linkedBrowser,
    [],
    async () => {
      const doc = content.document;
      await ContentTaskUtils.waitForCondition(
        () => doc.getElementById("zenLayoutList")?.children.length,
        "the layout picker is there"
      );
      return [...doc.getElementById("zenLayoutList").children].map(layout => ({
        layout: layout.getAttribute("layout"),
        selected: layout.classList.contains("selected"),
      }));
    }
  );
  Assert.deepEqual(
    layouts.map(({ layout }) => layout),
    ["single", "multiple"],
    "only the toolbar layouts are offered"
  );
  is(
    layouts.filter(({ selected }) => selected).length,
    1,
    "one layout is selected"
  );
  BrowserTestUtils.removeTab(tab);
});
