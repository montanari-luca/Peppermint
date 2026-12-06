/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Tab islands: a tab and the tabs it opens (links, target=_blank, window.open,
 * middle click) are grouped into a colored island.
 *
 * An island is a native tab-group flagged with the "peppermint-island"
 * attribute. The flag is derived from the group id prefix, which session
 * store keeps, so islands survive a restart without touching session store.
 * Once the opener is in an island, tabbrowser itself adds further children to
 * it; this module only creates the island and dissolves it when it is left
 * with a single tab.
 *
 * An island has no title: its colored border marks it, so it is never
 * collapsed (that would hide its tabs behind nothing). Ungroup Island and
 * Close Island are in the context menu of its tabs.
 */

const PREF_ENABLED = "peppermint.tabs.islands.enabled";
const FTL_FILE = "browser/peppermint-tab-islands.ftl";
const STYLE_URL =
  "chrome://browser/content/zen-styles/peppermint-tab-islands.css";
const TAB_MENU_ID = "tabContextMenu";
const TAB_MENU_ITEM_ID = "context_peppermintTabsToIsland";
const UNGROUP_ITEM_ID = "context_peppermintUngroupIsland";
const CLOSE_ITEM_ID = "context_peppermintCloseIsland";
const ISLAND_ATTR = "peppermint-island";
const READY_ATTR = "peppermint-island-ready";
const ID_PREFIX = "peppermint-island-";

/**
 * @param {string} id A tab group id
 * @returns {boolean} Whether the id was minted for an island
 */
export function isIslandId(id) {
  return typeof id == "string" && id.startsWith(ID_PREFIX);
}

/**
 * @param {MozTabbrowserTab} tab
 * @returns {boolean} Whether the tab is free to be put into a new island
 */
function isIslandCandidate(tab) {
  return !(
    tab.closing ||
    tab.pinned ||
    tab.group ||
    tab.splitView ||
    tab.hasAttribute("zen-essential") ||
    tab.hasAttribute("zen-empty-tab") ||
    tab.hasAttribute("zen-glance-tab")
  );
}

/**
 * @param {MozTabbrowserTab[]} tabs
 * @returns {boolean} Whether the tabs can be grouped into one new island
 */
export function canGroupIntoIsland(tabs) {
  if (tabs.length < 2 || !tabs.every(tab => tab?.isConnected)) {
    return false;
  }
  if (!tabs.every(isIslandCandidate)) {
    return false;
  }
  const workspace = tabs[0].getAttribute("zen-workspace-id");
  return tabs.every(tab => tab.getAttribute("zen-workspace-id") === workspace);
}

/**
 * @param {MozTabbrowserTab} opener The tab that opened the other one
 * @param {MozTabbrowserTab} tab The newly opened tab
 * @returns {boolean} Whether the two should be grouped into a new island
 */
export function canFormIsland(opener, tab) {
  return (
    !!opener && !!tab && opener !== tab && canGroupIntoIsland([opener, tab])
  );
}

/**
 * @param {MozTabbrowserTab} tab
 * @returns {boolean} Whether the tab is a view-source tab, which is opened as
 *   related to the current tab but is not browsing from it
 */
function isViewSource(tab) {
  const browser = tab.linkedBrowser;
  const spec = browser?.userTypedValue || browser?.currentURI?.spec || "";
  return spec.startsWith("view-source:");
}

/**
 * @param {MozTabbrowserTabGroup} group
 * @returns {MozTabbrowserTab[]} The tabs of the group that are not closing
 */
function liveTabs(group) {
  return group.tabs.filter(tab => !tab.closing);
}

class TabIslandsWindow {
  #win;
  #scanTimer = 0;

  constructor(win) {
    this.#win = win;
  }

  init() {
    const win = this.#win;
    const doc = win.document;
    win.MozXULElement.insertFTLIfNeeded(FTL_FILE);
    if (!doc.querySelector(`link[href="${STYLE_URL}"]`)) {
      const link = doc.createElement("link");
      link.rel = "stylesheet";
      link.href = STYLE_URL;
      (doc.querySelector("linkset") || doc.documentElement).appendChild(link);
    }

    for (const group of doc.querySelectorAll("tab-group")) {
      this.#adopt(group);
    }

    for (const type of [
      "TabOpen",
      "TabClose",
      "TabGroupCreate",
      "TabGroupCollapse",
      "TabGrouped",
      "TabUngrouped",
      "dragend",
    ]) {
      win.addEventListener(type, this);
    }
    doc.getElementById(TAB_MENU_ID)?.addEventListener("popupshowing", this);
    win.addEventListener("unload", () => this.#destroy(), { once: true });
  }

  #destroy() {
    if (this.#scanTimer) {
      this.#win.clearTimeout(this.#scanTimer);
      this.#scanTimer = 0;
    }
  }

  handleEvent(event) {
    switch (event.type) {
      case "TabOpen":
        this.#win.setTimeout(() => this.#onTabOpened(event.target), 0);
        break;
      case "TabGroupCreate":
        this.#adopt(event.target);
        break;
      case "TabGroupCollapse":
        if (event.target.hasAttribute?.(ISLAND_ATTR)) {
          event.target.collapsed = false;
        }
        break;
      case "TabClose":
      case "TabGrouped":
      case "TabUngrouped":
      case "dragend":
        this.#scheduleScan();
        break;
      case "command":
        this.#onTabMenuCommand(event.target);
        break;
      case "popupshowing":
        if (event.target.id == TAB_MENU_ID) {
          this.#updateTabMenu(event.target);
        }
        break;
    }
  }

  #adopt(group) {
    if (!isIslandId(group.id) || group.hasAttribute(ISLAND_ATTR)) {
      return;
    }
    group.setAttribute(ISLAND_ATTR, "");
    group.saveOnWindowClose = false;
    // Islands saved collapsed before they lost their header.
    if (group.collapsed) {
      group.collapsed = false;
    }
    // A restored island that is already full has been seen with several tabs.
    if (liveTabs(group).length > 1) {
      group.setAttribute(READY_ATTR, "");
    }
  }

  #onTabOpened(tab) {
    if (!Services.prefs.getBoolPref(PREF_ENABLED, true)) {
      return;
    }
    const opener = tab.openerTab;
    if (!canFormIsland(opener, tab) || isViewSource(tab)) {
      return;
    }
    this.#createIsland([opener, tab]);
  }

  /**
   * @param {MozTabbrowserTab[]} tabs The tabs to group, in tab strip order
   * @returns {MozTabbrowserTabGroup} The new island
   */
  #createIsland(tabs) {
    const group = this.#win.gBrowser.addTabGroup(tabs, {
      id: `${ID_PREFIX}${Date.now()}-${Math.round(Math.random() * 1000)}`,
      insertBefore: tabs[0],
    });
    group?.setAttribute(READY_ATTR, "");
    return group;
  }

  /**
   * @param {XULPopupElement} menu The tab context menu
   * @returns {MozTabbrowserTab} The tab the menu was opened on
   */
  #contextTab(menu) {
    const trigger = menu.triggerNode;
    return (
      trigger?.tab ||
      trigger?.closest?.("tab") ||
      this.#win.gBrowser.selectedTab
    );
  }

  /**
   * @param {string} id
   * @param {Element} anchor The item to add it after
   * @returns {XULElement} The context menu item, created the first time
   */
  #menuItem(id, anchor) {
    const doc = this.#win.document;
    let item = doc.getElementById(id);
    if (!item) {
      item = doc.createXULElement("menuitem");
      item.id = id;
      item.hidden = true;
      item.addEventListener("command", this);
      anchor.after(item);
    }
    return item;
  }

  /**
   * Shows "Add n Tabs to a New Island" next to Zen's "Join n Tabs" when the
   * selected tabs can form an island, and Ungroup Island and Close Island when
   * the menu is opened on a tab of an island.
   *
   * @param {XULPopupElement} menu
   */
  #updateTabMenu(menu) {
    const anchor = this.#win.document.getElementById("context_zenSplitTabs");
    if (!anchor) {
      return;
    }
    const toIsland = this.#menuItem(TAB_MENU_ITEM_ID, anchor);
    const ungroup = this.#menuItem(UNGROUP_ITEM_ID, toIsland);
    const close = this.#menuItem(CLOSE_ITEM_ID, ungroup);

    const tab = this.#contextTab(menu);
    const tabs = tab.multiselected ? this.#win.gBrowser.selectedTabs : [];
    const show =
      Services.prefs.getBoolPref(PREF_ENABLED, true) &&
      canGroupIntoIsland(tabs);
    toIsland.hidden = !show;
    if (show) {
      this.#win.document.l10n.setAttributes(
        toIsland,
        "peppermint-tabs-to-new-island",
        { tabCount: tabs.length }
      );
    }

    const island = tab.group?.hasAttribute(ISLAND_ATTR) ? tab.group : null;
    for (const [item, l10nId] of [
      [ungroup, "peppermint-island-ungroup"],
      [close, "peppermint-island-close"],
    ]) {
      item.hidden = !island;
      item.peppermintIsland = island;
      if (island) {
        this.#win.document.l10n.setAttributes(item, l10nId);
      }
    }
  }

  #onTabMenuCommand(item) {
    if (item.id == TAB_MENU_ITEM_ID) {
      this.#groupSelectedTabs();
      return;
    }
    const island = item.peppermintIsland;
    item.peppermintIsland = null;
    if (!island?.isConnected) {
      return;
    }
    if (item.id == UNGROUP_ITEM_ID) {
      this.#ungroup(island);
    } else if (item.id == CLOSE_ITEM_ID) {
      const { TabMetrics } = ChromeUtils.importESModule(
        "moz-src:///browser/components/tabbrowser/TabMetrics.sys.mjs"
      );
      this.#win.gBrowser.removeTabGroup(island, {
        metricsContext: TabMetrics.userTriggeredContext(
          TabMetrics.METRIC_SOURCE.TAB_MENU
        ),
      });
    }
  }

  #groupSelectedTabs() {
    const tabs = this.#win.gBrowser.selectedTabs;
    if (canGroupIntoIsland(tabs)) {
      this.#createIsland(tabs);
    }
  }

  #scheduleScan() {
    if (this.#scanTimer) {
      return;
    }
    this.#scanTimer = this.#win.setTimeout(() => {
      this.#scanTimer = 0;
      this.#scanIslands();
    }, 0);
  }

  /**
   * Marks islands that have held several tabs as ready, and ungroups the
   * ready ones that are down to a single tab. An island that was only just
   * restored may still be filling up, which is why it must have been seen
   * with several tabs before it can dissolve.
   */
  #scanIslands() {
    const { gBrowser, document } = this.#win;
    if (gBrowser.tabContainer.hasAttribute("movingtab")) {
      return;
    }
    for (const group of document.querySelectorAll(
      `tab-group[${ISLAND_ATTR}]`
    )) {
      const count = liveTabs(group).length;
      if (count > 1) {
        group.setAttribute(READY_ATTR, "");
      } else if (count == 1 && group.hasAttribute(READY_ATTR)) {
        this.#ungroup(group);
      }
    }
  }

  /**
   * Moves every tab out of the island, which removes the island once empty.
   * Not group.ungroupTabs(): it walks the group's direct children, while Zen
   * keeps the tabs in the group's container element, so it ungroups nothing.
   *
   * @param {MozTabbrowserTabGroup} group
   */
  #ungroup(group) {
    const { gBrowser } = this.#win;
    for (const tab of liveTabs(group).reverse()) {
      gBrowser.ungroupTab(tab);
    }
  }
}

export const PeppermintTabIslands = {
  /** @param {Window} win The browser window to add islands to */
  init(win) {
    new TabIslandsWindow(win).init();
  },
};
