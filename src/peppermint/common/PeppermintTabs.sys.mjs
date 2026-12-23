/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Every tab of every space in the window. gBrowser.tabs only reaches the
 * active space and the essentials. Zen caches the list between frames; it is
 * rebuilt here so a tab that just moved is counted in its new space.
 *
 * @param {Window} win
 * @returns {MozTabbrowserTab[]}
 */
export function allSpaceTabs(win) {
  const spaces = win.gZenWorkspaces;
  if (!spaces || !("allStoredTabs" in spaces)) {
    return win.gBrowser.tabs;
  }
  spaces.invalidateStoredTabs?.();
  return spaces.allStoredTabs;
}

/**
 * Every tab of every space in the windows, each once. Windows that share their
 * spaces all hold a copy of a tab, under the same id, and one copy has the
 * page. The others keep the time and address they were made with, so asking
 * them says a tab is idle while another window is using it.
 *
 * @param {Iterable<Window>} windows
 * @returns {{win: Window, tab: MozTabbrowserTab, lastAccessed: number}[]} The
 *   copy with the page, and when any copy was last used
 */
export function tabsAcrossWindows(windows) {
  const found = [];
  const byId = new Map();
  for (const win of windows) {
    for (const tab of allSpaceTabs(win)) {
      const lastAccessed = tab.lastAccessed || 0;
      const known = tab.id ? byId.get(tab.id) : null;
      if (!known) {
        const entry = { win, tab, lastAccessed };
        found.push(entry);
        if (tab.id) {
          byId.set(tab.id, entry);
        }
        continue;
      }
      known.lastAccessed = Math.max(known.lastAccessed, lastAccessed);
      if (tab._zenContentsVisible && !known.tab._zenContentsVisible) {
        known.win = win;
        known.tab = tab;
      }
    }
  }
  return found;
}

/**
 * Hard checks shared by every feature that unloads a tab on its own.
 * Policy (pinned, playing media, glance overlays) stays with the caller.
 *
 * @param {MozTabbrowserTab} tab
 * @param {MozTabbrowserTab} selected - The window's selected tab
 * @returns {boolean} The tab is loaded, off screen, and will not prompt
 */
export function isUnloadSafe(tab, selected) {
  if (
    !tab ||
    tab === selected ||
    tab.closing ||
    !tab.linkedPanel ||
    tab.hasAttribute("pending") ||
    // A load still in flight has an incomplete session entry.
    tab.hasAttribute("busy") ||
    tab.hasAttribute("zen-empty-tab") ||
    tab.hasAttribute("pictureinpicture") ||
    tab.isEmpty
  ) {
    return false;
  }
  const browser = tab.linkedBrowser;
  if (!browser || browser.zenModeActive) {
    return false;
  }
  // Same signal Firefox uses before it would show a beforeunload prompt.
  // Unloading here would raise that prompt on a background tab.
  if (
    browser.isRemoteBrowser &&
    browser.frameLoader &&
    browser.hasBeforeUnload
  ) {
    return false;
  }
  const group = tab.group;
  if (group?.hasAttribute("split-view-group") && selected?.group === group) {
    return false;
  }
  const glanceId = selected?.getAttribute("glance-id");
  return !glanceId || tab.getAttribute("glance-id") !== glanceId;
}

/**
 * @param {MozTabbrowserTab} tab
 * @returns {string} The address the tab shows or, for a tab that was never
 *   loaded, will show; empty when it has none
 */
export function tabUrl(tab) {
  try {
    return tab.linkedBrowser?.currentURI?.spec || "";
  } catch {
    return "";
  }
}

/**
 * Whether a tab may be closed into the archive on its own. Stricter than
 * `isUnloadSafe` about what the tab is (only plain web pages outside folders,
 * Essentials and split views), but it accepts a tab that is already unloaded,
 * the best candidate there is.
 *
 * @param {MozTabbrowserTab} tab
 * @param {MozTabbrowserTab} selected - The window's selected tab
 * @returns {boolean}
 */
export function isArchivable(tab, selected) {
  if (
    !tab ||
    tab === selected ||
    tab.closing ||
    tab.isEmpty ||
    tab.pinned ||
    tab.hasAttribute("busy") ||
    tab.hasAttribute("zen-empty-tab") ||
    tab.hasAttribute("zen-essential") ||
    tab.hasAttribute("zen-glance-tab") ||
    tab.hasAttribute("glance-id") ||
    tab.hasAttribute("pictureinpicture") ||
    tab.soundPlaying ||
    tab.hasAttribute("soundplaying")
  ) {
    return false;
  }
  const group = tab.group;
  if (group?.isZenFolder || group?.hasAttribute("split-view-group")) {
    return false;
  }
  const browser = tab.linkedBrowser;
  if (
    tab.linkedPanel &&
    !tab.hasAttribute("pending") &&
    browser?.isRemoteBrowser &&
    browser.frameLoader &&
    browser.hasBeforeUnload
  ) {
    return false;
  }
  return /^https?:/.test(tabUrl(tab));
}

/**
 * @param {string} raw - Host names separated by spaces, commas, semicolons
 *   or new lines
 * @returns {string[]} Lower-case hosts without a leading "*." or "."
 */
export function parseHostList(raw) {
  return String(raw || "")
    .split(/[\s,;]+/)
    .map(entry =>
      entry
        .trim()
        .toLowerCase()
        .replace(/^\*?\./, "")
    )
    .filter(Boolean);
}

/**
 * @param {string[]} hosts - From `parseHostList`
 * @param {MozTabbrowserTab} tab
 * @returns {boolean} The tab's site, or a domain it belongs to, is listed
 */
export function isTabHostListed(hosts, tab) {
  if (!hosts.length) {
    return false;
  }
  let host;
  try {
    host = tab.linkedBrowser.currentURI.host.toLowerCase();
  } catch {
    // Pages without a host (about:, file:) have no entry to match.
    return false;
  }
  return hosts.some(entry => host === entry || host.endsWith("." + entry));
}

/**
 * @param {MozTabbrowserTab} tab
 * @returns {boolean} The tab makes sound, shares a camera, microphone or
 *   screen, or backs a Glance overlay, so it has to keep running
 */
export function isTabWorkingInBackground(tab) {
  return (
    tab.soundPlaying ||
    tab.hasAttribute("soundplaying") ||
    tab.hasAttribute("sharing") ||
    tab.hasAttribute("zen-glance-tab") ||
    tab.hasAttribute("glance-id")
  );
}

/**
 * Unloads a tab without forcing it: a beforeunload handler or an open dialog
 * keeps it loaded. Session state is flushed first, so the tab comes back as
 * it was.
 *
 * @param {Window} win
 * @param {MozTabbrowserTab} tab
 * @param {() => boolean} stillWanted - Asked again once the state is flushed,
 *   since the tab may have been selected or started playing meanwhile
 * @param {object} [options] - Passed to `gBrowser.discardBrowser`
 * @returns {Promise<boolean>} Whether the tab was unloaded
 */
export async function discardTab(win, tab, stillWanted, options = {}) {
  await win.gBrowser.prepareDiscardBrowser(tab);
  if (win.closed || tab.closing || !stillWanted()) {
    return false;
  }
  return !!win.gBrowser.discardBrowser(tab, {
    ...options,
    forceDiscard: false,
  });
}
