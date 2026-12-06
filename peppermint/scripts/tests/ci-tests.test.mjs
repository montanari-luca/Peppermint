// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  checkSuites,
  failuresIn,
  killTree,
  listedSuites,
  processTree,
  zenSuites,
} from "../ci-tests.mjs";

test("every Peppermint suite is registered", () => {
  assert.deepEqual(checkSuites(), []);
});

test("an unlisted or missing suite is reported", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-suites-"));
  for (const name of ["listed", "forgotten"]) {
    fs.mkdirSync(path.join(dir, name));
    fs.writeFileSync(path.join(dir, name, "browser.toml"), "[DEFAULT]\n");
  }
  fs.writeFileSync(
    path.join(dir, "moz.build"),
    'BROWSER_CHROME_MANIFESTS += [\n    "listed/browser.toml",\n    "gone/browser.toml",\n]\n'
  );
  assert.deepEqual(checkSuites(dir), [
    "forgotten/browser.toml is not listed in moz.build, so it never runs",
    "moz.build lists gone/browser.toml, which does not exist",
  ]);
  fs.rmSync(dir, { recursive: true });
});

test("moz.build entries are parsed by manifest kind", () => {
  assert.deepEqual(
    listedSuites(
      'BROWSER_CHROME_MANIFESTS += ["a/browser.toml"]\nXPCSHELL_TESTS_MANIFESTS += ["b/xpcshell.toml"]'
    ),
    [
      { dir: "a", manifest: "browser.toml" },
      { dir: "b", manifest: "xpcshell.toml" },
    ]
  );
});

test("unexpected results and crashes are picked out of a log", () => {
  const log = [
    " 0:01.00 TEST_START: peppermint/tests/a/browser_a.js",
    " 0:02.00 TEST-PASS | browser_a.js | fine",
    " 0:03.00 TEST-UNEXPECTED-FAIL | peppermint/tests/a/browser_a.js | wrong - Got 1, expected 2",
    " 0:04.00 PROCESS-CRASH | application crashed [@ mozalloc_abort]",
    " 0:03.00 TEST-UNEXPECTED-FAIL | peppermint/tests/a/browser_a.js | wrong - Got 1, expected 2",
  ].join("\n");
  assert.deepEqual(failuresIn(log), [
    "TEST-UNEXPECTED-FAIL | peppermint/tests/a/browser_a.js | wrong - Got 1, expected 2",
    "PROCESS-CRASH | application crashed [@ mozalloc_abort]",
  ]);
  assert.deepEqual(failuresIn("TEST-PASS | ok"), []);
});

test("failures in mach's own log format are picked out too", () => {
  const log = [
    " 0:26.01 TEST_END: Test FAIL, expected PASS. Subtests passed 2/4. Unexpected 2",
    "FAIL test_a - Collapsing hides the tabs - 120 < 120",
    "Error Summary",
    "  FAIL test_a - Collapsing hides the tabs - 120 < 120",
  ].join("\n");
  assert.deepEqual(failuresIn(log), ["FAIL test_a - Collapsing hides the tabs - 120 < 120"]);
});

test("a process tree is read parents first", () => {
  const ps = ["1 0", "10 1", "11 10", "12 10", "13 11", "20 1", "  30   12  "].join("\n");
  assert.deepEqual(processTree(10, ps), [10, 11, 12, 13, 30]);
  assert.deepEqual(processTree(99, ps), [99]);
});

test("a timed-out suite takes processes in other groups down with it", {
  skip: process.platform === "win32",
}, async () => {
  // Like mozprocess, the child starts its own process in a new process group.
  const parent = spawn(
    process.execPath,
    [
      "-e",
      `const c = require("child_process").spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
       console.log(c.pid);
       setInterval(() => {}, 1000);`,
    ],
    { stdio: ["ignore", "pipe", "inherit"] }
  );
  const [chunk] = await once(parent.stdout, "data");
  const grandchild = Number(String(chunk).trim());
  const exited = once(parent, "exit");
  killTree(parent.pid);
  await exited;
  const alive = () => {
    try {
      process.kill(grandchild, 0);
      return true;
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 50 && alive(); i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(alive(), false, "the process in its own group is gone");
});

test("only the Zen suites the build registers run", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-zen-suites-"));
  for (const name of ["tabs", "removed", "mochitests"]) {
    fs.mkdirSync(path.join(dir, name));
  }
  const mozBuild = path.join(dir, "moz.build");
  fs.writeFileSync(
    mozBuild,
    'BROWSER_CHROME_MANIFESTS += [\n    "tabs/browser.toml",\n]\nMOCHITEST_MANIFESTS += ["mochitests/a/mochitest.toml"]\n'
  );
  assert.deepEqual(
    zenSuites(mozBuild, dir).map(suite => suite.dir),
    ["tabs"]
  );
  assert.deepEqual(
    zenSuites(path.join(dir, "absent.build"), dir).map(suite => suite.dir).sort(),
    ["removed", "tabs"]
  );
  fs.rmSync(dir, { recursive: true });
});
