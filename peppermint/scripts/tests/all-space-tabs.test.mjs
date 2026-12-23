// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../src/peppermint/", import.meta.url));
// Falls back to gBrowser.tabs in a window without spaces.
const ALLOWED = new Set([join("common", "PeppermintTabs.sys.mjs")]);

test("features do not take gBrowser.tabs for every tab", () => {
  const found = readdirSync(ROOT, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.m?js$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name))
    .map(file => ({ file: relative(ROOT, file), path: file }))
    .filter(({ file }) => !file.startsWith("tests") && !ALLOWED.has(file))
    .filter(({ path }) => /\bgBrowser\.tabs\b/.test(readFileSync(path, "utf8")))
    .map(({ file }) => file);
  assert.deepEqual(
    found,
    [],
    "gBrowser.tabs only holds the space on screen; use allSpaceTabs() or " +
      "tabsAcrossWindows() from common/PeppermintTabs.sys.mjs"
  );
});
