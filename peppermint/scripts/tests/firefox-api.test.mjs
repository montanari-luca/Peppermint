// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Firefox APIs that were renamed or removed: in chrome JavaScript the old
// name is just undefined, so the code fails quietly at runtime instead of
// at build time.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { listOverlayPatches, srcDir } from "../lib.mjs";

const RENAMED = [{ old: /\.ownerGlobal\b/, use: ".documentGlobal" }];

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return /\.(m?js|xhtml|html)$/.test(entry.name) ? [full] : [];
  });
}

function addedLines(patch) {
  return patch
    .split("\n")
    .filter(line => line.startsWith("+") && !line.startsWith("+++"))
    .map(line => line.slice(1));
}

test("Peppermint code uses the current Firefox API names", () => {
  const found = [];
  const check = (file, lines) =>
    lines.forEach((line, i) => {
      for (const { old, use } of RENAMED) {
        if (old.test(line)) {
          found.push(`${file}:${i + 1} uses ${old.source}, use ${use}`);
        }
      }
    });
  for (const file of sourceFiles(path.join(srcDir, "peppermint"))) {
    check(path.relative(srcDir, file), fs.readFileSync(file, "utf8").split("\n"));
  }
  for (const file of listOverlayPatches()) {
    check(path.basename(file), addedLines(fs.readFileSync(file, "utf8")));
  }
  assert.deepEqual(found, []);
});
