/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Peppermint's own pages live at mint://<page>.
 *
 * - mint://notes, saved, archive, report and vault are privileged pages: the
 *   mint: handler serves their chrome document with the system principal in
 *   the parent process, like an about: page, while the address stays mint://.
 *   Their old about: addresses (and about:logins for the Vault, see
 *   PeppermintVault) still work and are replaced by the mint:// one.
 * - mint://note[/<id>] is the note editor, an ordinary page in a content
 *   process (ZenNotepadProtocol).
 * - mint://homepage shows the homepage: it selects the empty tab and loads
 *   nothing.
 */

const PAGES = {
  notes: "chrome://browser/content/zen-notepad/notes.xhtml",
  saved: "chrome://browser/content/peppermint-reader/saved.xhtml",
  archive: "chrome://browser/content/peppermint-archive/archive.xhtml",
  report: "chrome://browser/content/peppermint-report/report.xhtml",
  vault: "chrome://browser/content/peppermint-vault/vault.xhtml",
};

/**
 * Every mint:// address a user can type, with what the address bar shows for
 * it: the page's title string and icon, and the words that suggest it.
 */
const DIRECTORY = [
  {
    page: "note",
    l10nId: "peppermint-mint-page-note",
    icon: "chrome://browser/skin/zen-icons/note.svg",
    keywords: ["note", "notepad"],
  },
  {
    page: "notes",
    l10nId: "peppermint-notes-title",
    icon: "chrome://browser/skin/zen-icons/tab.svg",
    keywords: ["notes"],
  },
  {
    page: "saved",
    l10nId: "peppermint-saved-title",
    icon: "chrome://browser/skin/zen-icons/reader-mode.svg",
    keywords: ["saved", "articles", "reading"],
  },
  {
    page: "archive",
    l10nId: "peppermint-archive-title",
    icon: "chrome://browser/skin/zen-icons/history.svg",
    keywords: ["archive"],
  },
  {
    page: "report",
    l10nId: "peppermint-report-title",
    icon: "chrome://browser/skin/zen-icons/tracking-protection.svg",
    keywords: ["report"],
  },
  {
    page: "vault",
    l10nId: "peppermint-vault-title",
    icon: "chrome://browser/skin/zen-icons/passwords.svg",
    keywords: ["vault", "passwords"],
  },
  {
    page: "homepage",
    l10nId: "peppermint-mint-page-homepage",
    icon: "chrome://browser/skin/zen-icons/home.svg",
    keywords: ["homepage"],
  },
];

const HOMEPAGE = "homepage";

/**
 * @param {nsIURI|string} uri
 * @returns {URL|null} The parsed mint: URL
 */
function parse(uri) {
  const url = URL.parse(typeof uri == "string" ? uri : (uri?.spec ?? ""));
  return url?.protocol == "mint:" ? url : null;
}

/**
 * @param {URL} url
 * @returns {boolean} Whether the URL names a page and nothing below it
 */
function isPageRoot(url) {
  return url.pathname == "" || url.pathname == "/";
}

export const MintPages = {
  PAGES: Object.keys(PAGES),
  DIRECTORY,

  /**
   * @param {string} page A key of PAGES, "note" or "homepage"
   * @param {string|URLSearchParams} [query]
   * @returns {string} The page's mint:// address
   */
  url(page, query = "") {
    const search = String(query);
    return `mint://${page}${search ? `?${search.replace(/^\?/, "")}` : ""}`;
  },

  /**
   * @param {nsIURI|string} uri
   * @returns {string|null} The privileged page a mint: address names
   */
  pageOf(uri) {
    const url = parse(uri);
    return url && isPageRoot(url) && Object.hasOwn(PAGES, url.hostname)
      ? url.hostname
      : null;
  },

  /**
   * @param {nsIURI|string} uri
   * @returns {string|null} The chrome document that serves the address
   */
  chromeURL(uri) {
    const page = this.pageOf(uri);
    return page ? PAGES[page] : null;
  },

  /**
   * @param {nsIURI|string} uri
   * @returns {boolean} Whether the address is a privileged Peppermint page
   */
  isChromePage(uri) {
    return !!this.pageOf(uri);
  },

  /**
   * @param {nsIURI|string} uri
   * @returns {boolean} Whether the address is mint://homepage
   */
  isHomepage(uri) {
    const url = parse(uri);
    return !!url && url.hostname == HOMEPAGE && isPageRoot(url);
  },

  /**
   * @param {string} spec
   * @returns {string|null} The mint:// address of an old about: one
   */
  fromAbout(spec) {
    const match = /^about:([a-z]+)(\?[^#]*)?(#.*)?$/i.exec(spec ?? "");
    const page = match?.[1].toLowerCase();
    return page && Object.hasOwn(PAGES, page)
      ? this.url(page, match[2] ?? "")
      : null;
  },

  /**
   * Opens a page in a new tab of the window.
   *
   * @param {Window} win
   * @param {string} page
   * @param {object} [options]
   * @param {string} [options.query]
   * @param {string} [options.where]
   */
  open(win, page, { query = "", where = "tab" } = {}) {
    win.openTrustedLinkIn(this.url(page, query), where);
  },

  /**
   * Replaces a top-level load of an old about: address in the window's tabs
   * with its mint:// address.
   *
   * @param {Window} win
   */
  watchWindow(win) {
    if (watched.has(win) || win.closed) {
      return;
    }
    // The first paint comes before DOMContentLoaded makes gBrowser.
    if (!win.gBrowser) {
      const retry = () => this.watchWindow(win);
      win.addEventListener("DOMContentLoaded", retry, { once: true });
      win.delayedStartupPromise?.then(retry);
      return;
    }
    watched.add(win);
    const redirect = (browser, progress, spec) => {
      const target = progress.isTopLevel && this.fromAbout(spec);
      if (!target || redirecting.has(browser)) {
        return;
      }
      redirecting.add(browser);
      try {
        browser.loadURI(Services.io.newURI(target), {
          triggeringPrincipal:
            Services.scriptSecurityManager.getSystemPrincipal(),
          loadFlags: Ci.nsIWebNavigation.LOAD_FLAGS_REPLACE_HISTORY,
        });
      } finally {
        redirecting.delete(browser);
      }
    };
    // The request seen here is a stand-in for the content process one and
    // cannot be cancelled, so the redirect is a new load that replaces it.
    win.gBrowser.addTabsProgressListener({
      QueryInterface: ChromeUtils.generateQI([
        "nsIWebProgressListener",
        "nsISupportsWeakReference",
      ]),
      onStateChange(browser, progress, request, flags) {
        const { STATE_START, STATE_IS_DOCUMENT } = Ci.nsIWebProgressListener;
        if (flags & STATE_START && flags & STATE_IS_DOCUMENT) {
          redirect(browser, progress, request?.URI?.spec);
        }
      },
      onLocationChange(browser, progress, _request, location) {
        redirect(browser, progress, location?.spec);
      },
    });
  },
};

const watched = new WeakSet();
const redirecting = new WeakSet();
