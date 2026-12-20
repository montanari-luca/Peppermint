// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// tools/ffprefs writes every entry it reads, so a Peppermint addition that
// Zen or Firefox also defines (same name and condition) ends up twice in the
// generated prefs and the winner depends on file order. Such a pref belongs in
// prefs/peppermint/overrides.yaml, which replaces Zen's entry. An override
// whose Zen entry is gone replaces nothing: it is an addition in disguise.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { root } from "../lib.mjs";

const prefsDir = path.join(root, "prefs");

function yamlFiles(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(entry =>
      entry.isDirectory()
        ? yamlFiles(path.join(dir, entry.name))
        : /\.ya?ml$/.test(entry.name)
          ? [path.join(dir, entry.name)]
          : []
    );
}

/** `name|condition` for every entry of a prefs file. */
export function prefKeys(text) {
  return text
    .split(/^(?=- name:)/m)
    .filter(entry => entry.startsWith("- name:"))
    .map(entry => {
      const name = /^- name:\s*(\S+)/.exec(entry)[1];
      const condition = /^\s+condition:\s*(.+?)\s*$/m.exec(entry)?.[1].replace(/^["']|["']$/g, "") ?? "";
      return `${name}|${condition.trim()}`;
    });
}

const upstream = new Map();
for (const owner of ["zen", "firefox"]) {
  for (const file of yamlFiles(path.join(prefsDir, owner))) {
    for (const key of prefKeys(fs.readFileSync(file, "utf8"))) {
      upstream.set(key, path.relative(root, file));
    }
  }
}

const peppermintFiles = yamlFiles(path.join(prefsDir, "peppermint"));
const describe = key => key.replace(/\|$/, "").replace("|", " if ");

test("Zen's and Firefox's prefs were read", () => {
  assert.ok(upstream.size > 100);
});

for (const file of peppermintFiles) {
  const rel = path.relative(root, file);
  const keys = prefKeys(fs.readFileSync(file, "utf8"));
  if (path.basename(file) === "overrides.yaml") {
    test(`${rel} only replaces prefs Zen or Firefox define`, () => {
      const orphans = keys.filter(key => !upstream.has(key));
      assert.deepEqual(orphans.map(describe), [], "move these to additions.yaml (or match Zen's condition)");
    });
  } else {
    test(`${rel} does not define a Zen or Firefox pref again`, () => {
      const twice = keys.filter(key => upstream.has(key));
      assert.deepEqual(
        twice.map(key => `${describe(key)} (${upstream.get(key)})`),
        [],
        "drop the entry, or move it to overrides.yaml when the value differs"
      );
    });
  }
}
