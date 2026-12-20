// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Keeps the Zen features listed in peppermint/removed-features.json out.
 *
 *   node peppermint/scripts/removed-features.mjs [--write-test-data]
 *
 * Reads every file the build takes from src/ as it is once Peppermint's
 * overlays apply (Zen's patches to Firefox files through the lines they add,
 * minus the ones an overlay takes out again) and lists each that still
 * reaches a removed feature. An upstream merge that wires one back in shows
 * up here, and in peppermint/scripts/tests/removed-features.test.mjs.
 *
 * --write-test-data refreshes the data src/peppermint/tests/removed_features
 * checks the built browser against.
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  listFiles,
  listOverlayPatches,
  patchTargets,
  root,
  runPatch,
  srcDir,
  tmpDir,
} from "./lib.mjs";

export const manifestFile = path.join(root, "peppermint", "removed-features.json");
export const testDataFile = path.join(
  srcDir,
  "peppermint",
  "tests",
  "removed_features",
  "removed-features.json"
);

const TEXT = /\.(m?js|jsm|json|xhtml|html|inc|css|mn|manifest|build|conf|ftl|toml|cpp|h|mm|rs|idl|patch)$/;

export function loadManifest() {
  return JSON.parse(fs.readFileSync(manifestFile, "utf8"));
}

/** What the mochitest checks in the built browser. */
export function testData(manifest = loadManifest()) {
  const data = {};
  for (const [id, feature] of Object.entries(manifest.features)) {
    data[id] = {
      modules: feature.modules ?? [],
      globals: feature.globals ?? [],
      actors: feature.actors ?? [],
      elements: feature.elements ?? [],
      prefPrefixes: feature.prefPrefixes ?? [],
      keptPrefs: feature.keptPrefs ?? [],
    };
  }
  return data;
}

function overlaysByTarget() {
  const map = new Map();
  for (const patch of listOverlayPatches()) {
    const text = fs.readFileSync(patch, "utf8");
    for (const target of patchTargets(text)) {
      map.set(target, { patch, text });
    }
  }
  return map;
}

function withOverlay(rel, content, overlay) {
  const work = tmpDir("pm-removed-");
  try {
    const file = path.join(work, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    const result = runPatch(
      ["-p1", "--forward", "--batch", "--no-backup-if-mismatch", "-i", overlay.patch],
      work
    );
    if (!result.ok) {
      throw new Error(`${path.relative(root, overlay.patch)} does not apply:\n${result.output}`);
    }
    return fs.readFileSync(file, "utf8");
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * @returns {{file: string, line: string}[]} The lines a Zen patch adds to a
 *   Firefox file, less those the file's Peppermint overlay removes again
 */
function addedLines(patchText, overlays) {
  const lines = [];
  let target = null;
  for (const line of patchText.split("\n")) {
    if (line.startsWith("+++ ")) {
      target = line.replace(/^\+\+\+ (b\/)?/, "").trim();
    } else if (line.startsWith("+") && target) {
      lines.push({ target, text: line.slice(1) });
    }
  }
  return lines.filter(({ target: file, text }) => {
    const overlay = overlays.get(file);
    return !overlay?.text.split("\n").some(l => l.startsWith("-") && l.slice(1).trim() === text.trim());
  });
}

/**
 * @returns {string[]} One line per place a shipped file still reaches a
 *   removed feature; empty when every one stays out.
 */
export function findViolations(manifest = loadManifest()) {
  const features = Object.entries(manifest.features);
  const removedPaths = features.flatMap(([, feature]) => feature.paths);
  const allowed = Object.keys(manifest.allowedReferences ?? {});
  const references = features.flatMap(([id, feature]) =>
    feature.references.map(reference => ({ id, reference }))
  );
  const overlays = overlaysByTarget();
  const violations = [];

  const check = (where, text) => {
    for (const { id, reference } of references) {
      if (text.includes(reference)) {
        violations.push(`${where}: "${reference}" (${id})`);
      }
    }
  };

  for (const file of listFiles(srcDir, f => TEXT.test(f))) {
    const rel = path.relative(srcDir, file).split(path.sep).join("/");
    if (
      removedPaths.some(p => rel.startsWith(p)) ||
      allowed.some(p => rel.startsWith(p) || path.basename(rel) === p)
    ) {
      continue;
    }
    const content = fs.readFileSync(file, "utf8");
    if (rel.endsWith(".patch")) {
      for (const { target, text } of addedLines(content, overlays)) {
        if (!allowed.some(p => target.startsWith(p))) {
          check(`${rel} (${target})`, text);
        }
      }
      continue;
    }
    const overlay = overlays.get(rel);
    check(rel, overlay ? withOverlay(rel, content, overlay) : content);
  }

  // Overlays on Firefox files ship the lines they add.
  for (const [target, overlay] of overlays) {
    if (fs.existsSync(path.join(srcDir, target))) {
      continue;
    }
    const added = overlay.text
      .split("\n")
      .filter(line => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");
    check(path.relative(root, overlay.patch), added);
  }

  // The build must not list the removed directories or test suites.
  const built = rel => {
    const overlay = overlays.get(rel);
    const content = fs.readFileSync(path.join(srcDir, rel), "utf8");
    return overlay ? withOverlay(rel, content, overlay) : content;
  };
  const zenDirs = built("zen/moz.build");
  const zenTests = built("zen/tests/moz.build");
  for (const [id, feature] of features) {
    for (const p of feature.paths) {
      const dir = p.match(/^zen\/([^/]+)\/$/)?.[1];
      if (dir && dir !== "boosts" && zenDirs.includes(`"${dir}"`)) {
        violations.push(`zen/moz.build: builds "${dir}" (${id})`);
      }
    }
    for (const suite of feature.tests ?? []) {
      const name = suite.replace(/^zen\/tests\//, "");
      if (zenTests.includes(`"${name}/browser.toml"`)) {
        violations.push(`zen/tests/moz.build: runs "${name}" (${id})`);
      }
    }
  }
  // zen/tests/ may name removed features, but a test the build still runs
  // must not load one of their files: in automation a missing resource or
  // chrome URL is a MOZ_CRASH that takes the whole suite down. Lazy getters
  // only load when a test uses them, so only eager loads count.
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const urls = features.flatMap(([id, feature]) =>
    [...(feature.modules ?? []), ...feature.references]
      .filter(reference => /^(resource|chrome|moz-src):\/\//.test(reference))
      .map(reference => ({
        id,
        reference,
        loads: new RegExp(
          `(?:\\b(?:importESModule|import|loadSubScript)\\s*\\(|\\bfrom)\\s*["'\`]${escape(reference)}`
        ),
      }))
  );
  for (const [, name, kind] of zenTests.matchAll(/"([^"]+)\/(browser|xpcshell|mochitest)\.toml"/g)) {
    const suite = `zen/tests/${name}`;
    const runs = new Set();
    for (const section of built(`${suite}/${kind}.toml`).split(/^(?=\[")/m)) {
      const test = /^\["([^"]+)"\]/.exec(section)?.[1];
      if (test && !/^disabled\s*=/m.test(section)) {
        runs.add(test);
      }
    }
    for (const file of listFiles(path.join(srcDir, suite), f => /\.m?js$/.test(f))) {
      const rel = path.relative(srcDir, file).split(path.sep).join("/");
      const inSuite = rel.slice(suite.length + 1);
      if (/^(browser|test)_/.test(path.basename(rel)) && !runs.has(inSuite)) {
        continue;
      }
      const text = built(rel);
      const found = new Set();
      for (const { id, reference, loads } of urls) {
        if (!found.has(id) && loads.test(text)) {
          found.add(id);
          violations.push(`${rel}: loads "${reference}" (${id})`);
        }
      }
    }
  }

  const boosts = built("zen/boosts/moz.build");
  for (const packaged of ["EXTRA_JS_MODULES", "FINAL_TARGET_FILES.actors"]) {
    if (boosts.includes(packaged)) {
      violations.push(`zen/boosts/moz.build: packages ${packaged} (boosts)`);
    }
  }
  return violations;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--write-test-data")) {
    fs.writeFileSync(testDataFile, `${JSON.stringify(testData(), null, 2)}\n`);
    console.log(`removed-features: wrote ${path.relative(root, testDataFile)}`);
  }
  const violations = findViolations();
  for (const violation of violations) {
    console.log(violation);
  }
  console.log(
    violations.length
      ? `removed-features: ${violations.length} references to removed features`
      : "removed-features: every removed feature stays out"
  );
  process.exitCode = violations.length ? 1 : 0;
}
