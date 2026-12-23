/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// gBrowser.tabs holds the tabs of the space on screen. Features that are
// about every tab have to reach the ones in the other spaces too.

const PREF_UNDERPOWERED = "zen.underpowered.enabled";

add_setup(function () {
  // Notes are encrypted; keep the tests off the real keychain.
  OSKeyStoreTestUtils.setup();
  registerCleanupFunction(async () => {
    Services.prefs.clearUserPref(PREF_UNDERPOWERED);
    await clearRecords("archive");
    lockNotes();
    await OSKeyStoreTestUtils.cleanup();
  });
});

add_task(async function test_tab_search_finds_and_opens_it() {
  const url = "https://example.org/?search";
  await withTabInOtherSpace(url, async (tab, space) => {
    Assert.deepEqual(await tabSearchResults("% search"), [url], "It is listed");
    await leaveTabSearch();
    Assert.deepEqual(
      await tabSearchResults("% elsewhere"),
      [url],
      "And found by the name of its space"
    );
    EventUtils.synthesizeKey("KEY_ArrowDown");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(
      () => gBrowser.selectedTab == tab,
      "Picking it goes to the tab"
    );
    await TestUtils.waitForCondition(
      () => gZenWorkspaces.activeWorkspace == space.uuid,
      "In its space"
    );
    gURLBar.searchMode = null;
  });
});

add_task(async function test_idle_tab_is_archived() {
  await withTabInOtherSpace("https://example.org/?idle", async (tab, space) => {
    freshenAllTabs();
    Assert.equal(await archiveIdleTabs(72), 0, "A recent tab stays");
    tab._lastAccessed = Date.now() - 100 * HOUR;
    Assert.equal(await archiveIdleTabs(72), 1, "An idle one is archived");
    Assert.ok(!tab.isConnected, "The tab is closed");
    const [record] = await listRecords("archive");
    Assert.equal(record.workspaceId, space.uuid, "It remembers its space");
    await clearRecords("archive");
  });
});

add_task(async function test_idle_tab_is_unloaded() {
  await SpecialPowers.pushPrefEnv({
    set: [["zen.tab-unloader.timeout-minutes", 10]],
  });
  await withTabInOtherSpace("https://example.org/?unload", async tab => {
    freshenAllTabs();
    Assert.equal(await ZenTabUnloader.unloadIdleTabs(), 0, "Not idle yet");
    tab._lastAccessed = Date.now() - HOUR;
    Assert.equal(await ZenTabUnloader.unloadIdleTabs(), 1, "Idle now");
    Assert.ok(isUnloaded(tab), "The tab is unloaded");
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_low_power_mode_freezes_and_thaws_it() {
  await SpecialPowers.pushPrefEnv({
    set: [["zen.underpowered.freeze-grace-seconds", 0]],
  });
  await withTabInOtherSpace("https://example.org/?freeze", async tab => {
    Services.prefs.setBoolPref(PREF_UNDERPOWERED, true);
    await TestUtils.waitForCondition(() => isUnloaded(tab), "It is frozen");
    Assert.greaterOrEqual(ZenUnderpowered.frozenCount, 1, "And counted");
    Services.prefs.setBoolPref(PREF_UNDERPOWERED, false);
    await TestUtils.waitForCondition(() => !isUnloaded(tab), "It comes back");
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_locking_notes_closes_it() {
  await withTabInOtherSpace("mint://note", async tab => {
    const address = tab.linkedBrowser.currentURI.spec;
    Assert.ok(address.startsWith("mint://note"), "The note is open");
    await ZenNotepadLock.lockOpenNotes();
    Assert.ok(isUnloaded(tab), "Its text is out of memory");
    Assert.equal(tab.linkedBrowser.currentURI.spec, address, "It stays a note");

    await ZenNotepadLock.lockOpenNotes();
    Assert.ok(isUnloaded(tab), "Locking again does not load it");
    Assert.equal(
      tab.linkedBrowser.currentURI.spec,
      address,
      "Nor does it lose its address"
    );
  });
});
