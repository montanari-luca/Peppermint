/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { MintPages } from "moz-src:///peppermint/mint/MintPages.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  newNoteChannel: "resource:///modules/zen/notepad/ZenNotepadProtocol.sys.mjs",
});

/**
 * Serves a privileged page the way nsAboutProtocolHandler serves an about:
 * page: the chrome document with the system principal, under the mint:
 * address (no LOAD_REPLACE, so the address bar and history keep it).
 *
 * @param {nsIURI} uri
 * @param {string} chromeURL
 * @param {nsILoadInfo} loadInfo
 */
function pageChannel(uri, chromeURL, loadInfo) {
  const channel = Services.io.newChannelFromURIWithLoadInfo(
    Services.io.newURI(chromeURL),
    loadInfo
  );
  channel.originalURI = uri;
  channel.loadFlags &= ~Ci.nsIChannel.LOAD_REPLACE;
  channel.owner = Services.scriptSecurityManager.getSystemPrincipal();
  return channel;
}

/**
 * mint://homepage selects the empty tab, which shows the homepage, and
 * closes the tab it was opened in when that tab has nothing else to show.
 *
 * @param {nsILoadInfo} loadInfo
 */
function showHomepage(loadInfo) {
  if (loadInfo.externalContentPolicyType != Ci.nsIContentPolicy.TYPE_DOCUMENT) {
    return;
  }
  const browser = loadInfo.browsingContext?.top?.embedderElement;
  const win = browser?.documentGlobal;
  const tab = win?.gBrowser?.getTabForBrowser(browser);
  if (!tab || !win.gZenWorkspaces) {
    return;
  }
  Services.tm.dispatchToMainThread(() => {
    if (win.closed) {
      return;
    }
    const fresh =
      !tab.closing &&
      !browser.canGoBack &&
      !browser.canGoForward &&
      (!browser.currentURI || browser.currentURI.spec == "about:blank");
    // A homepage address of its own would open this tab again.
    const fallback = MintPages.isHomepage(
      Services.prefs.getStringPref("browser.startup.homepage", "").split("|")[0]
    )
      ? "about:blank"
      : null;
    win.gZenWorkspaces.selectEmptyTab(fallback);
    if (fresh && tab != win.gBrowser.selectedTab) {
      win.gBrowser.removeTab(tab, { animate: false });
    }
  });
}

export class MintProtocolHandler {
  scheme = "mint";
  defaultPort = -1;

  allowPort() {
    return false;
  }

  newChannel(uri, loadInfo) {
    const chromeURL = MintPages.chromeURL(uri);
    if (chromeURL) {
      return pageChannel(uri, chromeURL, loadInfo);
    }
    if (MintPages.isHomepage(uri)) {
      showHomepage(loadInfo);
      throw Components.Exception("", Cr.NS_ERROR_ABORT);
    }
    return lazy.newNoteChannel(uri, loadInfo);
  }

  QueryInterface = ChromeUtils.generateQI(["nsIProtocolHandler"]);
}
