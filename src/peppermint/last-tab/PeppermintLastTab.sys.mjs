/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * One key that goes back to the tab you were on before, in any space, and
 * forward again when pressed twice. The key is in browser-sets (see the
 * shortcuts overlay patch) and in Zen's shortcut settings.
 */

import { allSpaceTabs } from "moz-src:///peppermint/common/PeppermintTabs.sys.mjs";

export const COMMAND = "cmd_peppermintLastTab";

// When each tab was left, as a running number: two switches can share a
// millisecond. Firefox's own times do not tell: lastAccessed is also set when
// a tab opens in the background, and lastSeenActive only in the front window.
const leftAt = new WeakMap();
let switches = 0;

// Windows on their way to a tab. Changing the space takes a moment.
const going = new WeakMap();

/**
 * @param {MozTabbrowserTab} tab
 * @param {MozTabbrowserTab} selected - The window's selected tab
 * @returns {boolean} The tab is on screen together with the selected one
 */
function isShownWith(tab, selected) {
  const group = tab.group;
  if (group?.hasAttribute("split-view-group") && group === selected.group) {
    return true;
  }
  const glanceId = selected.getAttribute("glance-id");
  return !!glanceId && tab.getAttribute("glance-id") === glanceId;
}

export const PeppermintLastTab = {
  /**
   * @param {Window} win - A browser window
   * @returns {MozTabbrowserTab|null} The tab seen last before the selected
   *   one, or null when no other tab has been looked at. Tabs of the previous
   *   session count while none was seen in this one.
   */
  find(win) {
    const { selectedTab, tabContainer } = win.gBrowser;
    let last = null;
    let lastLeft = 0;
    let restored = null;
    for (const tab of allSpaceTabs(win)) {
      if (
        tab === selectedTab ||
        tab.closing ||
        tab.hidden ||
        tab.hasAttribute("zen-empty-tab") ||
        tab.hasAttribute("zen-glance-tab") ||
        isShownWith(tab, selectedTab)
      ) {
        continue;
      }
      const left = leftAt.get(tab);
      if (left > lastLeft) {
        last = tab;
        lastLeft = left;
      } else if (
        tab.lastAccessed < tabContainer.startupTime &&
        tab.lastAccessed > (restored?.lastAccessed ?? 0)
      ) {
        restored = tab;
      }
    }
    return last ?? restored;
  },

  /**
   * A second press while the first still changes the space waits for it, so
   * two quick presses end where they started. Any more (a key held down) are
   * dropped.
   *
   * @param {Window} win - A browser window
   * @returns {Promise<boolean>} Whether another tab was selected
   */
  async go(win) {
    const state = going.get(win) ?? { count: 0, last: Promise.resolve() };
    if (state.count > 1) {
      return false;
    }
    going.set(win, state);
    state.count++;
    const turn = state.last.then(async () => {
      const tab = win.closed ? null : this.find(win);
      // Zen's own way in: it changes the space first when it has to.
      await (tab && win.gZenWorkspaces.switchTabIfNeeded(tab));
      return !!tab && win.gBrowser.selectedTab === tab;
    });
    state.last = turn.catch(() => {}).finally(() => state.count--);
    return turn;
  },

  /**
   * @param {Window} win - A browser window
   */
  initWindow(win) {
    const command = win.document.getElementById(COMMAND);
    if (!command || command.hasAttribute("peppermint-bound")) {
      return;
    }
    command.setAttribute("peppermint-bound", "true");
    command.addEventListener("command", () => this.go(win));
    // On the window: gBrowser is not there yet when the first one starts.
    win.addEventListener("TabSelect", event => {
      const { previousTab } = event.detail;
      if (previousTab) {
        leftAt.set(previousTab, ++switches);
      }
    });
  },
};
