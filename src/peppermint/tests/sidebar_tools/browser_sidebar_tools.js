/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { FOOT_AREA, TOOLS_AREA, toolsAreaDefaults } = ChromeUtils.importESModule(
  "moz-src:///peppermint/sidebar-tools/PeppermintSidebarTools.sys.mjs"
);

const GHOST = "zen-ghost-mode-button";
const UNDERPOWERED = "zen-underpowered-button";
const NOTE = "peppermint-mint-note-button";
const STATE_PREF = "browser.uiCustomization.state";
const GHOST_KNOWN_PREF = "zen.ghost-mode.migrated-button";

add_task(async function test_two_rows() {
  const foot = document.getElementById(FOOT_AREA);
  const tools = document.getElementById(TOOLS_AREA);
  ok(tools, "the tools row is in the window");
  ok(
    foot.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING,
    "the tools row comes after the foot bar"
  );
  Assert.greaterOrEqual(
    tools.getBoundingClientRect().top,
    foot.getBoundingClientRect().bottom - 1,
    "the tools row sits under the foot bar"
  );

  const footIds = CustomizableUI.getWidgetIdsInArea(FOOT_AREA);
  ok(footIds.includes("zen-workspaces-button"), "Spaces stay in the foot bar");
  ok(
    footIds.includes("zen-library-button") ||
      footIds.includes("downloads-button"),
    "the Library stays in the foot bar"
  );
  Assert.deepEqual(
    CustomizableUI.getWidgetIdsInArea(TOOLS_AREA),
    [GHOST, UNDERPOWERED, NOTE],
    "the tools row holds Ghost Mode, Underpowered Mode and Mint Note"
  );
  for (const id of [GHOST, UNDERPOWERED, NOTE]) {
    is(document.getElementById(id)?.parentElement, tools, `${id} is drawn`);
  }
});

add_task(async function test_mint_note_opens_a_new_note() {
  const opened = BrowserTestUtils.waitForNewTab(
    gBrowser,
    url => url.startsWith("mint://note"),
    true
  );
  document.getElementById(NOTE).click();
  const tab = await opened;
  ok(
    tab.linkedBrowser.currentURI.spec.startsWith("mint://note"),
    "the button opens mint://note"
  );
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_defaults_keep_the_user_layout() {
  const unplaced = { getPlacementOfWidget: () => null };
  const defaultsFor = async (placements, extra = []) => {
    await SpecialPowers.pushPrefEnv({
      set: [
        [STATE_PREF, placements ? JSON.stringify({ placements }) : ""],
        ...extra,
      ],
    });
    try {
      return toolsAreaDefaults(unplaced);
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  };
  const all = [GHOST, UNDERPOWERED, NOTE];

  Assert.deepEqual(await defaultsFor(null), all, "a new profile gets all");
  Assert.deepEqual(
    await defaultsFor({ [TOOLS_AREA]: [NOTE] }),
    all,
    "a profile that has the row resets to all"
  );
  Assert.deepEqual(
    await defaultsFor({ [FOOT_AREA]: [GHOST, UNDERPOWERED] }),
    all,
    "buttons in the foot bar move to the row"
  );
  Assert.deepEqual(
    await defaultsFor({ [FOOT_AREA]: [UNDERPOWERED], "nav-bar": [GHOST] }),
    [UNDERPOWERED, NOTE],
    "a button the user moved elsewhere stays there"
  );
  Assert.deepEqual(
    await defaultsFor({ [FOOT_AREA]: [UNDERPOWERED] }, [
      [GHOST_KNOWN_PREF, true],
    ]),
    [UNDERPOWERED, NOTE],
    "a button the user removed stays removed"
  );
  Assert.deepEqual(
    await defaultsFor({ [FOOT_AREA]: [UNDERPOWERED] }, [
      [GHOST_KNOWN_PREF, false],
    ]),
    all,
    "a button the profile never had is added"
  );
});
