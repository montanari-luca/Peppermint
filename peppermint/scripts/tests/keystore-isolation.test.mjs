// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// A test that opens or saves a note reaches the OS keystore. Without
// OSKeyStoreTestUtils it uses the real keychain item: macOS then shows an
// access prompt nobody can answer in a headless run, and the test hangs.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { srcDir } from "../lib.mjs";

const testsDir = path.join(srcDir, "peppermint", "tests");
const REACHES_NOTES =
  /mint:\/\/note|note-about-page|open-notepad|saveNote\(|MintNotepad|ZenNotepadStore/;
const ISOLATES = /OSKeyStoreTestUtils\.setup\(\)/;

const suites = fs
  .readdirSync(testsDir, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => path.join(testsDir, entry.name));

const read = file => fs.readFileSync(file, "utf8");

test("some suites open notes", () => {
  assert.ok(
    suites.some(dir =>
      fs.readdirSync(dir).some(name => name.endsWith(".js") && REACHES_NOTES.test(read(path.join(dir, name))))
    )
  );
});

for (const dir of suites) {
  const head = path.join(dir, "head.js");
  const headIsolates = fs.existsSync(head) && ISOLATES.test(read(head));
  const files = fs
    .readdirSync(dir)
    .filter(name => /^browser_.*\.js$/.test(name))
    .filter(name => REACHES_NOTES.test(read(path.join(dir, name))));
  for (const name of files) {
    test(`${path.basename(dir)}/${name} uses a throwaway keystore`, () => {
      assert.ok(
        headIsolates || ISOLATES.test(read(path.join(dir, name))),
        "call OSKeyStoreTestUtils.setup() in the suite's head.js (see tests/notepad/head.js)"
      );
    });
  }
}
