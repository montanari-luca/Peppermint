// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Shared helpers for the Peppermint overlay tooling.
 *
 * Layout recap:
 *   src/                      Zen's tree (never edited for Peppermint changes)
 *   src/peppermint/           Peppermint-owned code, symlinked into engine/peppermint
 *   peppermint/patches/       one patch per edited engine file, grouped by feature
 */

import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
export const engineDir = path.join(root, "engine");
export const srcDir = path.join(root, "src");
export const patchesDir = path.join(root, "peppermint", "patches");
export const filesDir = path.join(root, "peppermint", "files");
export const stateDir = path.join(root, ".dotbuild", "peppermint-overlay");

const PATCH_CANDIDATES = [
  process.env.PATCH_EXE,
  "C:/mozilla-build/msys2/usr/bin/patch.exe",
  "C:/mozilla-build/bin/patch.exe",
  "/opt/homebrew/bin/gpatch",
  "/usr/local/bin/gpatch",
].filter(Boolean);

function findOnPath(name) {
  const locator = process.platform === "win32" ? "where" : "which";
  const found = spawnSync(locator, [name], { encoding: "utf8" });
  if (found.status !== 0) {
    return null;
  }
  const line = found.stdout.split(/\r?\n/).find(Boolean);
  return line && fs.existsSync(line.trim()) ? line.trim() : null;
}

export function findPatchExe() {
  for (const candidate of PATCH_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  const exe = findOnPath("gpatch") || findOnPath("patch");
  if (!exe) {
    throw new Error(
      "GNU patch not found. Install MozillaBuild/gpatch or set PATCH_EXE."
    );
  }
  return exe;
}

/** Recursively list files below dir, returning absolute paths. */
export function listFiles(dir, predicate = () => true, out = []) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listFiles(full, predicate, out);
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

/** The Firefox major version engine/ is pinned to (surfer.json). */
export function engineMajor() {
  const surfer = JSON.parse(fs.readFileSync(path.join(root, "surfer.json"), "utf8"));
  return Number(surfer.version.version.split(".")[0]);
}

/**
 * Compat folders hold what Peppermint needs only while the engine is older
 * than the Firefox Zen targets: peppermint/patches/fx<N>-compat/ (overlays,
 * acks.json) and src/peppermint/fx<N>-compat/ (shims). Once the engine moves
 * past N they are obsolete. Returns { dir, major } for each one that exists.
 */
export function compatFolders() {
  const found = [];
  for (const parent of [patchesDir, path.join(srcDir, "peppermint")]) {
    if (!fs.existsSync(parent)) {
      continue;
    }
    for (const name of fs.readdirSync(parent)) {
      const match = /^fx(\d+)-compat$/.exec(name);
      if (match) {
        found.push({ dir: path.join(parent, name), major: Number(match[1]) });
      }
    }
  }
  return found;
}

/** Overlay patches sorted so that application order is stable. */
export function listOverlayPatches() {
  const major = engineMajor();
  const retired = compatFolders()
    .filter(folder => folder.major < major)
    .map(folder => folder.dir + path.sep);
  return listFiles(
    patchesDir,
    f => f.endsWith(".patch") && !retired.some(dir => f.startsWith(dir))
  ).sort();
}

/** Files a unified diff touches, taken from its `+++ b/...` headers. */
export function patchTargets(patchText) {
  const targets = [];
  for (const line of patchText.split("\n")) {
    const match = /^\+\+\+ b\/(\S+)/.exec(line);
    if (match) {
      targets.push(match[1]);
    }
  }
  return targets;
}

/**
 * The hunks of a unified diff, each with its target and its text, plus two
 * ways to recognise the same change in another version of the patch, both
 * blind to indentation: `key`, its changed lines (the same change moved to
 * other surroundings), and `sides`, the text before and after it (the same
 * change that diff aligned differently, keeping a line as context instead of
 * removing and re-adding it).
 */
export function parseHunks(text) {
  const lines = text.split("\n");
  const hunks = [];
  let target = null;
  for (let i = 0; i < lines.length; i++) {
    const file = /^\+\+\+ b\/(\S+)/.exec(lines[i]);
    if (file) {
      target = file[1];
      continue;
    }
    const header = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(lines[i]);
    if (!header || !target) {
      continue;
    }
    let oldLeft = header[1] === undefined ? 1 : Number(header[1]);
    let newLeft = header[2] === undefined ? 1 : Number(header[2]);
    const body = [lines[i]];
    let j = i + 1;
    while (j < lines.length && (oldLeft > 0 || newLeft > 0 || lines[j].startsWith("\\"))) {
      const line = lines[j];
      if (line.startsWith("\\")) {
        // "\ No newline at end of file"
      } else if (line.startsWith("-")) {
        oldLeft--;
      } else if (line.startsWith("+")) {
        newLeft--;
      } else if (line.startsWith(" ") || line === "") {
        oldLeft--;
        newLeft--;
      } else {
        break;
      }
      body.push(line);
      j++;
    }
    const content = body.slice(1).filter(l => !l.startsWith("\\"));
    const changed = content.filter(l => /^[-+]/.test(l)).map(l => l[0] + l.slice(1).trim());
    const key = `${target}\n${changed.join("\n")}`;
    const side = sign => content.filter(l => l[0] !== sign).map(l => l.slice(1).trim()).join("\n");
    hunks.push({
      target,
      text: `--- a/${target}\n+++ b/${target}\n${body.join("\n")}\n`,
      key,
      sides: `${target}\n${side("+")}\n\0\n${side("-")}`,
      hash: crypto.createHash("sha1").update(key).digest("hex").slice(0, 12),
      summary: changed.slice(0, 3).join(" | ").slice(0, 160),
    });
    i = j - 1;
  }
  return hunks;
}

/**
 * Splits a patch into the sections that edit existing files and the sections
 * that create new files, text or binary. New files have nothing in the engine
 * to adapt against, so they are carried over unchanged.
 */
export function splitCreated(text) {
  const sections = text.split(/^(?=diff --git )/m);
  const isCreated = section => /^new file mode /m.test(section) || /^--- \/dev\/null/m.test(section);
  return {
    edits: sections.filter(s => !isCreated(s)).join(""),
    created: sections.filter(isCreated).join(""),
  };
}

/** @returns {string[]} The files a patch creates, text or binary. */
export function createdFiles(text) {
  return [
    ...new Set([
      ...[...text.matchAll(/^diff --git a\/\S+ b\/(\S+)\r?\nnew file mode /gm)].map(m => m[1]),
      ...[...text.matchAll(/^--- \/dev\/null\r?\n\+\+\+ b\/(\S+)/gm)].map(m => m[1]),
    ]),
  ];
}

/**
 * @param {{rel: string, text: string}[]} patches
 * @returns {Record<string, {hash: string, targets: string[]}>} Each patch's
 *   hash and the engine files it edits or creates (binary ones included), by
 *   path.
 */
export function patchRecords(patches) {
  const records = {};
  for (const { rel, text } of patches) {
    const targets = new Set([
      ...[...text.matchAll(/^\+\+\+ b\/(\S+)/gm)].map(m => m[1]),
      ...[...text.matchAll(/^diff --git a\/\S+ b\/(\S+)/gm)].map(m => m[1]),
    ]);
    records[rel] = {
      hash: crypto.createHash("sha1").update(text).digest("hex"),
      targets: [...targets].sort(),
    };
  }
  return records;
}

/**
 * Surfer re-applies a patch by reversing its current version first, so the
 * edits of a patch upstream deleted stay in engine/, and a patch upstream
 * changed cannot be reversed and looks as if it no longer fits the engine.
 *
 * @returns {string[]} The engine files to put back to Firefox's copy before
 *   Surfer runs: every file a patch that is gone or changed since `previous`
 *   edited or created. Surfer then applies the patches that edit them now.
 */
export function staleTargets(previous, current) {
  const files = new Set();
  for (const [rel, old] of Object.entries(previous)) {
    if (current[rel]?.hash !== old.hash) {
      old.targets.forEach(file => files.add(file));
    }
  }
  return [...files].sort();
}

export function patchName(engineRelPath) {
  return engineRelPath.split("/").join("__") + ".patch";
}

/** Replace an engine symlink (into src/) by a regular copy of its target. */
export function materialize(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) {
    const content = fs.readFileSync(file);
    fs.unlinkSync(file);
    fs.writeFileSync(file, content);
    return true;
  }
  return false;
}

export function runPatch(args, cwd, input) {
  const result = spawnSync(findPatchExe(), args, {
    cwd,
    input,
    encoding: "utf8",
  });
  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

export function git(args, cwd = root, options = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

export function gitShow(cwd, spec) {
  try {
    return execFileSync("git", ["show", spec], {
      cwd,
      encoding: "buffer",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

export function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * Compute what an engine file looks like with only Zen's own changes: the
 * pristine Firefox file (engine HEAD) or Zen's src copy, followed by every
 * Zen .patch under src/ that targets it. Returns a Buffer, or null when the
 * file does not exist in that state.
 */
export function zenOnlyContent(relPath) {
  const srcFile = path.join(srcDir, relPath);
  const srcTracked = gitShowSrc(relPath);
  if (srcTracked) {
    return srcTracked;
  }
  if (fs.existsSync(srcFile) && !relPath.endsWith(".patch")) {
    // Untracked src file: nothing upstream to diff against.
    return null;
  }

  const patches = listFiles(srcDir, f => f.endsWith(".patch")).sort();
  const relevant = [];
  for (const patch of patches) {
    const text = fs.readFileSync(patch, "utf8");
    if (patchTargets(text).includes(relPath)) {
      relevant.push({ patch, text });
    }
  }

  const work = tmpDir("pm-zenonly-");
  try {
    const pristine = gitShow(engineDir, `HEAD:${relPath}`);
    if (pristine) {
      fs.mkdirSync(path.dirname(path.join(work, relPath)), { recursive: true });
      fs.writeFileSync(path.join(work, relPath), pristine);
    }
    for (const { patch, text } of relevant) {
      // Seed any other file the patch touches so multi-file patches apply.
      for (const other of patchTargets(text)) {
        const dest = path.join(work, other);
        if (!fs.existsSync(dest)) {
          const content = gitShow(engineDir, `HEAD:${other}`);
          if (content) {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, content);
          }
        }
      }
      const result = runPatch(
        ["-p1", "--forward", "--batch", "--no-backup-if-mismatch", "-i", patch],
        work
      );
      if (!result.ok && !/previously applied|already/i.test(result.output)) {
        throw new Error(
          `Zen patch ${path.relative(root, patch)} failed on a pristine file:\n${result.output}`
        );
      }
    }
    const final = path.join(work, relPath);
    return fs.existsSync(final) ? fs.readFileSync(final) : null;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Content of a src file as committed (the upstream-owned version). During the
 * one-off migration PM_BASE_REF points at the upstream merge-base instead.
 */
function gitShowSrc(relPath) {
  return gitShow(root, `${process.env.PM_BASE_REF || "HEAD"}:src/${relPath}`);
}
