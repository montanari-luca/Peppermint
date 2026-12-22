/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { MintPages } from "moz-src:///peppermint/mint/MintPages.sys.mjs";

/**
 * Every feature Peppermint adds, in one list. The features pane in Settings
 * reads it, and so will the feature tour and the shortcut sheet.
 *
 * Adding a feature is an entry here and three messages in
 * browser/preferences/zen-preferences.ftl:
 *
 *   peppermint-feature-<id>               its name
 *   peppermint-feature-<id>-description   one line on what it does
 *   peppermint-feature-<id>-keywords      other words people search for
 *
 * Fields:
 *   id        unique, used in the Fluent ids
 *   category  one of CATEGORIES
 *   icon      file name in chrome://browser/skin/zen-icons/
 *   pref      boolean pref that turns it on and off (optional)
 *   pane      Settings pane with its options (optional)
 *   url       page it opens (optional)
 *   command   id of the <command> its keyboard shortcut runs (optional)
 *   startup   the name PeppermintStartup starts it under, so the startup
 *             doctor can offer to turn a slow one off (optional)
 *   added     the feature generation it arrived in (see GENERATION); missing
 *             means 1, the features Peppermint had before the feature tour
 */

// Raise this when a release adds features, and give those features
// `added: GENERATION`. The feature tour then announces them once, and the
// features pane marks them "New" until it has been opened.
export const GENERATION = 4;

export const CATEGORIES = ["privacy", "tabs", "address-bar", "tools", "system"];

export const FEATURES = [
  // Privacy
  {
    id: "ad-blocker",
    category: "privacy",
    icon: "tracking-protection-fill.svg",
    pane: "paneZenAdblock",
  },
  {
    id: "cookie-banner-blocker",
    category: "privacy",
    icon: "cookies-fill.svg",
    pref: "zen.cookie-consent.enabled",
    startup: "ZenCookieConsent",
  },
  {
    id: "tracking-parameter-removal",
    category: "privacy",
    icon: "link.svg",
    pref: "privacy.query_stripping.enabled",
    added: 2,
  },
  {
    id: "clean-links",
    category: "privacy",
    icon: "link.svg",
    pref: "peppermint.clean-links.enabled",
    startup: "PeppermintCleanLinks",
    added: 2,
  },
  {
    id: "site-privacy",
    category: "privacy",
    icon: "forget.svg",
    pref: "peppermint.site-privacy.enabled",
    startup: "PeppermintSitePrivacy",
    added: 2,
  },
  {
    id: "lookalike-warning",
    category: "privacy",
    icon: "security-warning.svg",
    pref: "peppermint.lookalike.enabled",
    startup: "PeppermintLookalike",
    added: 2,
  },
  {
    id: "permission-auto-revoke",
    category: "privacy",
    icon: "permissions.svg",
    pref: "peppermint.permissions.auto-revoke.enabled",
    startup: "PeppermintPermissionAutoRevoke",
    added: 2,
  },
  {
    id: "fingerprinting-protection",
    category: "privacy",
    icon: "tracking-protection.svg",
    pref: "privacy.fingerprintingProtection",
    added: 2,
  },
  {
    id: "isolated-spaces",
    category: "privacy",
    icon: "permissions.svg",
    pref: "peppermint.spaces.isolate-new",
    pane: "paneZenSpacesTabs",
    startup: "Isolated spaces",
    added: 3,
  },
  {
    id: "ghost-mode",
    category: "privacy",
    icon: "private-window.svg",
    pane: "paneZenGhostMode",
    command: "Tools:PrivateBrowsing",
    startup: "PeppermintGhostMode",
  },
  {
    id: "vault",
    category: "privacy",
    icon: "passwords.svg",
    pref: "peppermint.vault.enabled",
    url: MintPages.url("vault"),
    startup: "PeppermintVault",
  },

  // Tabs
  {
    id: "tab-islands",
    category: "tabs",
    icon: "folder.svg",
    pref: "peppermint.tabs.islands.enabled",
    startup: "PeppermintTabIslands",
  },
  {
    id: "tab-archive",
    category: "tabs",
    icon: "history.svg",
    url: MintPages.url("archive"),
    startup: "PeppermintTabArchive",
  },
  {
    id: "tab-unloader",
    category: "tabs",
    icon: "bolt.svg",
    pane: "paneZenPerformance",
    startup: "ZenTabUnloader",
  },
  {
    id: "undo-close",
    category: "tabs",
    icon: "arrow-rotate-anticlockwise.svg",
    pref: "peppermint.tabs.undo-close-toast",
    startup: "PeppermintUndoClose",
    added: 2,
  },
  {
    id: "tab-close-confirm",
    category: "tabs",
    icon: "close.svg",
    pref: "peppermint.tabs.confirm-close-button",
  },
  {
    id: "tab-numbers",
    category: "tabs",
    icon: "tab.svg",
    startup: "PeppermintTabNumbers",
  },
  {
    id: "last-tab",
    category: "tabs",
    icon: "arrow-rotate-anticlockwise.svg",
    command: "cmd_peppermintLastTab",
    startup: "PeppermintLastTab",
    added: 4,
  },

  // Address bar
  {
    id: "tab-search",
    category: "address-bar",
    icon: "search-glass.svg",
    pref: "peppermint.urlbar.tab-search.enabled",
    startup: "Tab search",
  },
  {
    id: "popular-sites",
    category: "address-bar",
    icon: "search-page.svg",
    pref: "peppermint.urlbar.popular-sites.enabled",
    startup: "Popular sites suggestions",
  },
  {
    id: "omni-utils",
    category: "address-bar",
    icon: "developer.svg",
    pref: "peppermint.urlbar.omni-utils.enabled",
    startup: "Omni utils",
  },
  {
    id: "url-snippets",
    category: "address-bar",
    icon: "brackets-curly.svg",
    pane: "paneZenUrlSnippets",
  },

  // Tools
  {
    id: "notepad",
    category: "tools",
    icon: "edit-theme.svg",
    url: MintPages.url("notes"),
  },
  {
    id: "reader",
    category: "tools",
    icon: "reader-mode.svg",
    url: MintPages.url("saved"),
    command: "View:ReaderView",
    startup: "PeppermintReader",
  },
  {
    id: "screenshot-editor",
    category: "tools",
    icon: "screenshot.svg",
    pref: "peppermint.screenshot.editor.enabled",
    command: "Browser:Screenshot",
    startup: "PeppermintScreenshotEditor",
  },
  {
    id: "shortcut-sheet",
    category: "tools",
    icon: "brackets-curly.svg",
    url: "about:keyboard",
    command: "cmd_peppermintShortcutSheet",
    startup: "PeppermintShortcutSheet",
    added: 2,
  },
  {
    id: "report",
    category: "tools",
    icon: "sliders.svg",
    url: MintPages.url("report"),
  },
  {
    id: "homepage",
    category: "tools",
    icon: "home.svg",
    pane: "paneZenHomepage",
  },

  // System
  {
    id: "janitor",
    category: "system",
    icon: "sparkles.svg",
    pref: "peppermint.janitor.enabled",
    pane: "paneZenJanitor",
    startup: "PeppermintJanitor",
  },
  {
    id: "underpowered",
    category: "system",
    icon: "battery-low.svg",
    pref: "zen.underpowered.enabled",
    pane: "paneZenPerformance",
    startup: "ZenUnderpowered",
  },
  {
    id: "startup-doctor",
    category: "system",
    icon: "bolt.svg",
    pref: "peppermint.startup-doctor.enabled",
    url: MintPages.url("report"),
    added: 2,
  },
  {
    id: "updater",
    category: "system",
    icon: "arrow-rotate-anticlockwise.svg",
    pref: "peppermint.update.enabled",
    startup: "PeppermintUpdater",
  },
];

/**
 * @param {object} feature - An entry of FEATURES
 * @returns {{name: string, description: string, keywords: string}} Its
 *   Fluent message ids
 */
export function featureL10nIds(feature) {
  const base = `peppermint-feature-${feature.id}`;
  return {
    name: base,
    description: `${base}-description`,
    keywords: `${base}-keywords`,
  };
}

/**
 * @param {object} feature - An entry of FEATURES
 * @returns {number} The generation it arrived in
 */
export function addedIn(feature) {
  return feature.added ?? 1;
}

/**
 * @param {number} seen - The newest generation the user has seen
 * @returns {object[]} The features that arrived after it
 */
export function newFeatures(seen) {
  return FEATURES.filter(feature => addedIn(feature) > seen);
}
