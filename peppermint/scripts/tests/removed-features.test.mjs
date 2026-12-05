// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Boosts, Little Zen, Live Folders and Zen Mods are out of Peppermint for
// good (peppermint/removed-features.json). These checks need no build, so an
// upstream merge that wires one of them back in fails on the sync branch.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { listFiles, srcDir } from "../lib.mjs";
import {
  findViolations,
  loadManifest,
  testData,
  testDataFile,
} from "../removed-features.mjs";

const manifest = loadManifest();

test("no shipped file reaches a removed feature", () => {
  assert.deepEqual(findViolations(manifest), []);
});

test("every watched reference still names something in Zen's sources", () => {
  // A reference Zen no longer uses would watch nothing.
  const sources = listFiles(path.join(srcDir, "zen"))
    .concat(listFiles(path.join(srcDir, "browser")))
    .map(file => fs.readFileSync(file, "latin1"))
    .join("\n");
  for (const [id, feature] of Object.entries(manifest.features)) {
    for (const reference of feature.references) {
      assert.ok(sources.includes(reference), `${id}: "${reference}" appears nowhere`);
    }
    for (const p of feature.paths) {
      assert.ok(fs.existsSync(path.join(srcDir, p)), `${id}: ${p} does not exist`);
    }
  }
});

test("the browser test checks what the manifest lists", () => {
  assert.deepEqual(
    JSON.parse(fs.readFileSync(testDataFile, "utf8")),
    testData(manifest),
    "run `node peppermint/scripts/removed-features.mjs --write-test-data`"
  );
});

test("every removed feature lists the prefs it drops", () => {
  for (const [id, feature] of Object.entries(manifest.features)) {
    assert.ok(feature.prefPrefixes?.length, `${id} has no prefPrefixes`);
  }
});
