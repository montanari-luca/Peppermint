// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The fx<N>-compat convention and the import adapter's hunk matching
// (surfer-import.mjs).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { compatFolders, createdFiles, engineMajor, parseHunks, root, splitCreated } from "../lib.mjs";

test("no compat folder outlives the Firefox version it was written for", () => {
  const stale = compatFolders()
    .filter(folder => folder.major < engineMajor())
    .map(folder => path.relative(root, folder.dir));
  assert.deepEqual(
    stale,
    [],
    `The engine is Firefox ${engineMajor()}: delete these folders and their acks (see their README.md)`
  );
});

test("compat acknowledgements name a Zen patch, a known action and a reason", () => {
  for (const folder of compatFolders()) {
    const file = path.join(folder.dir, "acks.json");
    if (!fs.existsSync(file)) {
      continue;
    }
    for (const ack of JSON.parse(fs.readFileSync(file, "utf8")).acks) {
      assert.match(ack.patch, /^src\/.+\.patch$/, JSON.stringify(ack));
      assert.match(ack.hunk, /^[0-9a-f]{12}$/, JSON.stringify(ack));
      assert.ok(["skip", "fuzz", "keep-old"].includes(ack.action), JSON.stringify(ack));
      assert.ok(ack.reason?.trim(), `${ack.hunk} needs a reason`);
    }
  }
});

const before = `diff --git a/a.js b/a.js
--- a/a.js
+++ b/a.js
@@ -1,4 +1,4 @@
 function f() {
-  return 1;
+  return 2;
 }
@@ -10,3 +10,4 @@ g
 x
+y
 z
\\ No newline at end of file
`;

const reindented = `diff --git a/a.js b/a.js
--- a/a.js
+++ b/a.js
@@ -5,4 +5,4 @@ export class A {
   f() {
-    return 1;
+    return 2;
   }
`;

test("hunks are split with their own file header", () => {
  const hunks = parseHunks(before);
  assert.equal(hunks.length, 2);
  assert.ok(hunks.every(h => h.target === "a.js"));
  assert.ok(hunks[0].text.startsWith("--- a/a.js\n+++ b/a.js\n@@ -1,4 +1,4 @@"));
  assert.ok(hunks[1].text.includes("\\ No newline at end of file"));
});

test("a re-indented hunk has the same key, a different change does not", () => {
  const [first, second] = parseHunks(before);
  const [moved] = parseHunks(reindented);
  assert.equal(moved.key, first.key);
  assert.equal(moved.hash, first.hash);
  assert.notEqual(second.key, first.key);
  const changed = parseHunks(reindented.replace("return 2;", "return 3;"))[0];
  assert.notEqual(changed.hash, first.hash);
});

test("a hunk diff aligned differently has the same sides", () => {
  const removeReadd = `--- a/b.js
+++ b/b.js
@@ -1,3 +1,4 @@
 a
-b
+x
+b
 c
`;
  const keepContext = `--- a/b.js
+++ b/b.js
@@ -1,3 +1,4 @@
 a
+x
 b
 c
`;
  const [first] = parseHunks(removeReadd);
  const [second] = parseHunks(keepContext);
  assert.notEqual(first.key, second.key);
  assert.equal(first.sides, second.sides);
});


const CREATING = `diff --git a/a.js b/a.js
--- a/a.js
+++ b/a.js
@@ -1 +1 @@
-old
+new
diff --git a/new.js b/new.js
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/new.js
@@ -0,0 +1 @@
+made
diff --git a/img/new.png b/img/new.png
new file mode 100644
index 0000000..2222222
GIT binary patch
literal 4
LcmZ?wbhEa1

literal 0
HcmV?d00001

`;

test("new files, binary ones too, are carried over and never adapted", () => {
  const { edits, created } = splitCreated(CREATING);
  assert.match(edits, /\+\+\+ b\/a\.js/);
  assert.doesNotMatch(edits, /new file mode|GIT binary patch/);
  assert.match(created, /\+\+\+ b\/new\.js/);
  assert.match(created, /GIT binary patch/);
  assert.deepEqual(createdFiles(CREATING).sort(), ["img/new.png", "new.js"]);
});

test("files of deleted or changed src patches are reset before an import", async () => {
  const { patchRecords, staleTargets } = await import("../lib.mjs");
  const edit = (file, line) =>
    `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-a\n+${line}\n`;
  const created = "diff --git a/img/new.png b/img/new.png\nnew file mode 100644\nGIT binary patch\n";
  const previous = patchRecords([
    { rel: "src/kept.patch", text: edit("kept.js", "b") },
    { rel: "src/changed.patch", text: edit("changed.js", "b") },
    { rel: "src/deleted.patch", text: edit("Info.plist.in", "b") + created },
  ]);
  const current = patchRecords([
    { rel: "src/kept.patch", text: edit("kept.js", "b") },
    { rel: "src/changed.patch", text: edit("changed.js", "c") },
    { rel: "src/added.patch", text: edit("added.js", "b") },
  ]);
  assert.deepEqual(previous["src/deleted.patch"].targets, ["Info.plist.in", "img/new.png"]);
  assert.deepEqual(staleTargets(previous, current), ["Info.plist.in", "changed.js", "img/new.png"]);
  assert.deepEqual(staleTargets(current, current), []);
});
