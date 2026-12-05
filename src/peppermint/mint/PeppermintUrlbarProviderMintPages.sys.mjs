/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { UrlbarProvider } from "moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs";
import { ProvidersManager } from "moz-src:///browser/components/urlbar/UrlbarProvidersManager.sys.mjs";
import { MintPages } from "moz-src:///peppermint/mint/MintPages.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  UrlbarResult: "chrome://browser/content/urlbar/UrlbarResult.mjs",
  UrlbarShared: "chrome://browser/content/urlbar/UrlbarShared.mjs",
});

ChromeUtils.defineLazyGetter(lazy, "l10n", () => {
  return new Localization(
    [
      "browser/peppermint-mint-pages.ftl",
      "browser/peppermint-notes.ftl",
      "browser/peppermint-reader.ftl",
      "browser/peppermint-tab-archive.ftl",
      "browser/peppermint-report.ftl",
      "browser/peppermint-vault.ftl",
    ],
    true
  );
});

const PROVIDER_NAME = "PeppermintUrlbarProviderMintPages";
const MIN_KEYWORD_LENGTH = 3;

/**
 * @param {string} query The trimmed, lower case address bar text
 * @returns {object[]} The DIRECTORY entries the text asks for
 */
export function matchMintPages(query) {
  if (!query) {
    return [];
  }
  if (query.startsWith("mint:")) {
    return MintPages.DIRECTORY.filter(entry =>
      MintPages.url(entry.page).startsWith(query)
    );
  }
  if (query.length < MIN_KEYWORD_LENGTH) {
    return [];
  }
  return MintPages.DIRECTORY.filter(entry =>
    entry.keywords.some(keyword => keyword.startsWith(query))
  );
}

/**
 * Suggests Peppermint's mint:// pages when the address bar text is the start
 * of one of their addresses or names.
 */
export class PeppermintUrlbarProviderMintPages extends UrlbarProvider {
  get name() {
    return PROVIDER_NAME;
  }

  get type() {
    return lazy.UrlbarShared.PROVIDER_TYPE.PROFILE;
  }

  async isActive(queryContext) {
    return !!matchMintPages(queryContext.trimmedLowerCaseSearchString).length;
  }

  async startQuery(queryContext, addCallback) {
    const entries = matchMintPages(queryContext.trimmedLowerCaseSearchString);
    const titles = await lazy.l10n.formatValues(
      entries.map(entry => ({ id: entry.l10nId }))
    );
    entries.forEach((entry, index) => {
      const result = new lazy.UrlbarResult({
        type: lazy.UrlbarShared.RESULT_TYPE.URL,
        source: lazy.UrlbarShared.RESULT_SOURCE.OTHER_LOCAL,
        suggestedIndex: index,
        payload: {
          title: titles[index],
          url: MintPages.url(entry.page),
          icon: entry.icon,
        },
        highlights: {
          title: lazy.UrlbarShared.HIGHLIGHT.TYPED,
          url: lazy.UrlbarShared.HIGHLIGHT.TYPED,
        },
      });
      addCallback(this, result);
    });
  }
}

export function registerMintPagesProvider() {
  const manager = ProvidersManager.getInstanceForSap("urlbar");
  if (!manager.getProvider(PROVIDER_NAME)) {
    manager.registerProvider(new PeppermintUrlbarProviderMintPages());
  }
}
