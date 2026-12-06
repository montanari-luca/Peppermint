/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

ChromeUtils.defineESModuleGetters(this, {
  MintPages: "moz-src:///peppermint/mint/MintPages.sys.mjs",
  registerMintPagesProvider:
    "moz-src:///peppermint/mint/PeppermintUrlbarProviderMintPages.sys.mjs",
  UrlbarTestUtils: "resource://testing-common/UrlbarTestUtils.sys.mjs",
});

const WEB_PAGE = "https://example.com/";

async function waitForPage(tab, url) {
  await TestUtils.waitForCondition(
    () =>
      tab.linkedBrowser.currentURI.spec == url &&
      tab.linkedBrowser.contentDocument?.readyState == "complete",
    `${url} loaded`
  );
}

add_task(async function test_pages_load_in_the_parent_at_their_mint_address() {
  for (const page of MintPages.PAGES) {
    const url = MintPages.url(page);
    const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
    await waitForPage(tab, url);
    const browser = tab.linkedBrowser;
    ok(!browser.isRemoteBrowser, `${url} is in the parent process`);
    is(
      browser.contentDocument.nodePrincipal.isSystemPrincipal,
      true,
      `${url} has the system principal`
    );
    is(
      browser.contentDocument.documentURI,
      url,
      `${url} keeps its address in the document`
    );
    ok(gURLBar.value.includes(url), `the address bar shows ${url}`);
    ok(
      gIdentityHandler._isSecureInternalUI,
      `${url} counts as Peppermint's own page`
    );
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function test_about_addresses_move_to_mint() {
  for (const page of MintPages.PAGES) {
    const tab = await BrowserTestUtils.openNewForegroundTab({
      gBrowser,
      opening: `about:${page}?from=old`,
      waitForLoad: false,
    });
    const url = MintPages.url(page, "from=old");
    await waitForPage(tab, url);
    ok(
      !tab.linkedBrowser.canGoBack,
      `about:${page} is replaced in the history by ${url}`
    );
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function test_back_and_forward_switch_processes() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, WEB_PAGE);
  const browser = tab.linkedBrowser;
  const url = MintPages.url("saved");

  let moved = BrowserTestUtils.waitForLocationChange(gBrowser, url);
  BrowserTestUtils.startLoadingURIString(browser, url);
  await moved;
  await waitForPage(tab, url);
  ok(!tab.linkedBrowser.isRemoteBrowser, "the page left the web process");

  moved = BrowserTestUtils.waitForLocationChange(gBrowser, WEB_PAGE);
  gBrowser.goBack();
  await moved;
  ok(tab.linkedBrowser.isRemoteBrowser, "back is a web page again");

  moved = BrowserTestUtils.waitForLocationChange(gBrowser, url);
  gBrowser.goForward();
  await moved;
  await waitForPage(tab, url);
  ok(!tab.linkedBrowser.isRemoteBrowser, "forward is in the parent again");

  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_restored_tab_keeps_its_page() {
  const url = MintPages.url("archive");
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
  await waitForPage(tab, url);

  const copy = SessionStore.duplicateTab(window, tab);
  await waitForPage(copy, url);
  ok(!copy.linkedBrowser.isRemoteBrowser, "the restored page is privileged");

  BrowserTestUtils.removeTab(copy);
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_web_pages_cannot_open_mint_pages() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, WEB_PAGE);
  for (const url of [MintPages.url("notes"), MintPages.url("note")]) {
    const outcome = await SpecialPowers.spawn(
      tab.linkedBrowser,
      [url],
      target =>
        content.wrappedJSObject.eval(`(() => {
          try {
            location.href = ${JSON.stringify(target)};
            return "navigated";
          } catch (e) {
            return "blocked";
          }
        })()`)
    );
    is(outcome, "blocked", `a web page cannot load ${url}`);
  }
  is(tab.linkedBrowser.currentURI.spec, WEB_PAGE, "the web page stays");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_address_bar_suggests_mint_pages() {
  registerMintPagesProvider();
  const suggested = async value => {
    await UrlbarTestUtils.promiseAutocompleteResultPopup({
      window,
      waitForFocus,
      value,
    });
    const urls = [];
    for (let i = 0; i < UrlbarTestUtils.getResultCount(window); i++) {
      const { result } = await UrlbarTestUtils.getDetailsOfResultAt(window, i);
      // History and the heuristic result also hold visited mint:// pages.
      if (result.providerName == "PeppermintUrlbarProviderMintPages") {
        urls.push(result.payload.url);
      }
    }
    await UrlbarTestUtils.promisePopupClose(window);
    return urls;
  };

  Assert.deepEqual(
    (await suggested("mint://")).sort(),
    MintPages.DIRECTORY.map(entry => MintPages.url(entry.page)).sort(),
    "mint:// lists every page"
  );
  Assert.deepEqual(
    await suggested("mint://ar"),
    [MintPages.url("archive")],
    "the address narrows the list"
  );
  ok(
    (await suggested("vau")).includes(MintPages.url("vault")),
    "a page's name suggests it"
  );
  Assert.deepEqual(await suggested("va"), [], "two letters suggest nothing");
});
