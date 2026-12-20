// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * `surfer import` that survives Zen patches written for a different Firefox
 * build than the one in engine/.
 *
 * Zen's dev branch often carries patches for the next Firefox candidate while
 * surfer.json still pins the current release. When one of Zen's patches no
 * longer applies cleanly, this wrapper rewrites it in src/ against the real
 * engine files, one hunk at a time:
 *
 * - A hunk that makes the same change as a hunk of the previous version of
 *   the patch (the last one that applied to this engine, see previousRef()):
 *   same changed lines, or same text before and after it, ignoring
 *   indentation. It is applied in that previous, known-good shape; upstream
 *   only moved, re-indented or re-diffed it for the newer Firefox.
 * - A hunk upstream added or changed is applied exactly (any line offset, no
 *   fuzz), then ignoring whitespace. Without a previous version, fuzz 2 is
 *   allowed, as nothing better is known.
 * - A hunk that cannot be placed fails the import, unless
 *   peppermint/patches/fx<major>-compat/acks.json acknowledges it ("skip" it,
 *   or allow "fuzz" 2). A hunk of the previous version that upstream dropped
 *   is left out, unless acknowledged as "keep-old". Nothing is dropped
 *   silently.
 *
 * What was done is written to .dotbuild/peppermint-compat-report.json, which
 * sync-upstream.mjs copies into the sync pull request.
 *
 * Rewritten patches are listed in peppermint/compat-patches.txt. After an
 * upstream merge, take upstream's version of those files and run
 * `npm run import`; the wrapper regenerates them.
 *
 * Before Surfer runs, every engine file that a src/ patch deleted or changed
 * since the last import touched goes back to Firefox's copy (see
 * staleTargets() in lib.mjs), so a deleted patch leaves nothing behind and a
 * changed one is applied as it is instead of being rewritten.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  engineDir,
  engineMajor,
  gitShow,
  listFiles,
  createdFiles,
  parseHunks,
  patchRecords,
  patchesDir,
  root,
  runPatch,
  splitCreated,
  srcDir,
  staleTargets,
  tmpDir,
} from "./lib.mjs";

const listFile = path.join(root, "peppermint", "compat-patches.txt");
const reportFile = path.join(root, ".dotbuild", "peppermint-compat-report.json");
// The src/ patches of the last import that succeeded (see staleTargets()).
const recordFile = path.join(root, ".dotbuild", "peppermint-src-patches.json");
const MAX_ROUNDS = 60;

const engineVersion = JSON.parse(fs.readFileSync(path.join(root, "surfer.json"), "utf8")).version.version;
const acksFile = path.join(patchesDir, `fx${engineMajor()}-compat`, "acks.json");
const acks = fs.existsSync(acksFile) ? JSON.parse(fs.readFileSync(acksFile, "utf8")).acks : [];
const report = { engine: engineVersion, prevRef: null, patches: {} };

function runSurfer() {
  const result = spawnSync("npx", ["surfer", "import"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    // npx is a .cmd file on Windows and cannot be started without a shell.
    shell: process.platform === "win32",
  });
  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

function failingPatch(output) {
  const match = /Command failed[^\n]*git apply[^\n]*?(\S+\.patch)/.exec(output);
  if (!match) {
    return null;
  }
  // Listed and compared with forward slashes on every platform.
  const rel = path.relative(root, match[1]).split(path.sep).join("/");
  return rel.startsWith("src/") ? rel : null;
}

/**
 * Firefox renames scripts between releases (tab.js became tab.mjs), so a patch
 * for the next candidate may name a file the pinned engine still calls by its
 * old name. Returns the path the engine really has, or null.
 */
function resolveTarget(target) {
  const swaps = [
    [/\.mjs$/, ".js"],
    [/\.js$/, ".mjs"],
    [/\.sys\.mjs$/, ".jsm"],
    [/\.jsm$/, ".sys.mjs"],
  ];
  const candidates = [target, ...swaps.filter(([re]) => re.test(target)).map(([re, to]) => target.replace(re, to))];
  return candidates.find(c => gitShow(engineDir, `HEAD:${c}`)) ?? null;
}

function targetsOf(text) {
  return [...text.matchAll(/^\+\+\+ b\/(\S+)/gm)].map(m => m[1]);
}

/**
 * What the engine files look like just before `patchPath` is applied:
 * pristine Firefox plus every earlier patch (Surfer applies them in path
 * order) that touches the same files. Built from scratch because engine/ may
 * still hold the result of an older version of the patch.
 */
function stateBefore(patchPath, targets, dir) {
  const seed = target => {
    const dest = path.join(dir, target);
    if (!fs.existsSync(dest)) {
      const content = gitShow(engineDir, `HEAD:${target}`);
      if (content) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content);
      }
    }
  };
  targets.forEach(seed);
  const earlier = listFiles(srcDir, f => f.endsWith(".patch"))
    .sort()
    .filter(f => f < patchPath);
  for (const other of earlier) {
    const text = fs.readFileSync(other, "utf8");
    const touched = targetsOf(text);
    if (!touched.some(t => targets.includes(t))) {
      continue;
    }
    touched.forEach(seed);
    runPatch(
      ["-p1", "-F3", "--forward", "--force", "--batch", "--no-backup-if-mismatch", "-r", "/dev/null", "-i", other],
      dir
    );
  }
}

function runGit(...args) {
  return spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
}

/**
 * The commit whose src/ holds the last versions of Zen's patches that applied
 * to this engine: PM_PREV_REF when set, HEAD during a merge, otherwise the
 * state just before the most recent upstream merge on this branch.
 */
function previousRef() {
  if (process.env.PM_PREV_REF) {
    return process.env.PM_PREV_REF;
  }
  if (runGit("rev-parse", "-q", "--verify", "MERGE_HEAD").status === 0) {
    return "HEAD";
  }
  const merges = runGit("log", "--first-parent", "--merges", "--format=%H %P", "-n", "200", "HEAD");
  for (const line of (merges.stdout ?? "").split("\n").filter(Boolean)) {
    const [, first, second] = line.split(" ");
    if (second && runGit("merge-base", "--is-ancestor", second, "refs/remotes/upstream/dev").status === 0) {
      return first;
    }
  }
  return null;
}

function gitText(spec) {
  const result = runGit("show", spec);
  return result.status === 0 ? result.stdout : null;
}

function resolveTargets(text) {
  for (const target of targetsOf(text)) {
    const actual = resolveTarget(target);
    if (actual && actual !== target) {
      text = text.split(target).join(actual);
    }
  }
  return text;
}

/**
 * The previous version of a patch: same path at previousRef(), or, when
 * upstream renamed it (drag-and-drop-js.patch became drag-and-drop-mjs.patch
 * when Firefox made the file a module), a patch of the same directory there
 * that edits the same engine files.
 */
function previousVersion(patchRel, targets) {
  const ref = (report.prevRef ??= previousRef());
  if (!ref) {
    return null;
  }
  const same = gitText(`${ref}:${patchRel}`);
  if (same !== null) {
    return { from: `${patchRel}@${ref}`, text: resolveTargets(splitCreated(same).edits) };
  }
  const dir = path.posix.dirname(patchRel);
  const names = runGit("ls-tree", "--name-only", `${ref}:${dir}/`);
  const wanted = [...targets].sort().join("\n");
  for (const name of (names.stdout ?? "").split("\n").filter(n => n.endsWith(".patch"))) {
    const text = gitText(`${ref}:${dir}/${name}`);
    const edits = text && resolveTargets(splitCreated(text).edits);
    if (edits && [...targetsOf(edits)].sort().join("\n") === wanted) {
      return { from: `${dir}/${name}@${ref}`, text: edits };
    }
  }
  return null;
}

/**
 * Applies one hunk to the files under `dir`. "exact" and "whitespace" use
 * `git apply`, as Surfer does: GNU patch takes a hunk with more context
 * before the change than after it for the end of a file and refuses it
 * anywhere else, and some of Zen's hand-written hunks are shaped like that.
 * "fuzz" uses GNU patch with fuzz 2.
 */
function applyHunk(hunk, dir, work, mode) {
  const file = path.join(work, "hunk.patch");
  fs.writeFileSync(file, hunk.text);
  if (mode === "fuzz") {
    return runPatch(
      ["-p1", "-F2", "--forward", "--batch", "--no-backup-if-mismatch", "-r", "/dev/null", "-i", file],
      dir
    );
  }
  const result = spawnSync(
    "git",
    ["apply", ...(mode === "whitespace" ? ["--ignore-whitespace"] : []), file],
    {
      cwd: dir,
      encoding: "utf8",
      // `dir` is outside any repository; never let git find one above it.
      env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dir) },
    }
  );
  return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function ackFor(patchRel, hunk, action) {
  return acks.find(a => a.patch === patchRel && a.hunk === hunk.hash && a.action === action);
}

function regenerate(patchRel) {
  const patchPath = path.join(root, patchRel);
  const { edits, created } = splitCreated(fs.readFileSync(patchPath, "utf8"));
  // A binary edit has no hunks to place; rewriting the patch would lose it.
  if (!targetsOf(edits).length || /^--- \/dev\/null/m.test(edits) || /^GIT binary patch$/m.test(edits)) {
    return false;
  }
  const text = resolveTargets(edits);
  const targets = targetsOf(text);
  const previous = previousVersion(patchRel, targets);
  const entry = (report.patches[patchRel] = {
    previous: previous?.from ?? null,
    kept: 0,
    exact: 0,
    whitespace: 0,
    fuzzed: [],
    skipped: [],
    keptOld: [],
    droppedUpstream: [],
    unplaced: [],
  });

  const work = tmpDir("pm-rebase-");
  try {
    const before = path.join(work, "before");
    const after = path.join(work, "after");
    fs.mkdirSync(before, { recursive: true });
    stateBefore(patchPath, targets, before);
    for (const target of targets) {
      if (!fs.existsSync(path.join(before, target))) {
        return false;
      }
      fs.mkdirSync(path.dirname(path.join(after, target)), { recursive: true });
      fs.copyFileSync(path.join(before, target), path.join(after, target));
    }

    // Fuzz 3 ignores every context line and drops a hunk at its old line
    // number, wherever that now is (it once put a tuple entry inside an
    // unrelated loop), so it is never used. Fuzz 2 is only used for hunks
    // known to be right for this engine, or acknowledged.
    const newHunks = parseHunks(text);
    const oldHunks = previous && previous.text !== text ? parseHunks(previous.text) : [];
    const unpaired = [...oldHunks];
    const describe = h => ({ hash: h.hash, target: h.target, change: h.summary });
    const place = (hunk, modes) => modes.find(mode => applyHunk(hunk, after, work, mode).ok);
    for (const hunk of newHunks) {
      let index = unpaired.findIndex(o => o.key === hunk.key);
      if (index === -1) {
        index = unpaired.findIndex(o => o.sides === hunk.sides);
      }
      const old = index === -1 ? null : unpaired.splice(index, 1)[0];
      if (ackFor(patchRel, hunk, "skip")) {
        entry.skipped.push(describe(hunk));
        continue;
      }
      if (old && place(old, ["exact", "whitespace", "fuzz"])) {
        entry.kept++;
        continue;
      }
      const fuzz = !previous || ackFor(patchRel, hunk, "fuzz");
      const mode = place(hunk, fuzz ? ["exact", "whitespace", "fuzz"] : ["exact", "whitespace"]);
      if (mode === "exact") {
        entry.exact++;
      } else if (mode === "whitespace") {
        entry.whitespace++;
      } else if (mode === "fuzz") {
        entry.fuzzed.push(describe(hunk));
      } else {
        entry.unplaced.push(describe(hunk));
      }
    }
    for (const old of unpaired) {
      if (!ackFor(patchRel, old, "keep-old")) {
        entry.droppedUpstream.push(describe(old));
      } else if (place(old, ["exact", "whitespace", "fuzz"])) {
        entry.keptOld.push(describe(old));
      } else {
        entry.unplaced.push(describe(old));
      }
    }

    if (entry.unplaced.length) {
      const rel = path.relative(root, acksFile).split(path.sep).join("/");
      console.error(
        `surfer-import: ${patchRel}: ${entry.unplaced.length} hunks cannot be placed on Firefox ${engineVersion}` +
          (previous ? ` (previous version: ${previous.from})` : "") +
          ":\n" +
          entry.unplaced.map(h => `  ${h.hash} ${h.target}: ${h.change}`).join("\n") +
          (entry.droppedUpstream.length
            ? "\n  upstream also dropped these hunks of the previous version:\n" +
              entry.droppedUpstream.map(h => `  ${h.hash} ${h.target}: ${h.change}`).join("\n")
            : "") +
          `\nCarry the change in a peppermint/patches/fx${engineMajor()}-compat overlay or a shim, then acknowledge each hunk in ${rel}:\n` +
          '  { "patch": "<patch>", "hunk": "<hash>", "action": "skip" | "fuzz" | "keep-old", "reason": "..." }'
      );
      return false;
    }

    let out = "";
    for (const target of targets) {
      // git's indent heuristic keeps inserted blocks aligned to the code
      // structure; plain diff may slide them so the hunk no longer reads as
      // "already applied" when the patch is applied a second time.
      const diff = spawnSync(
        "git",
        ["diff", "--no-index", "--no-ext-diff", "--indent-heuristic", "-U3", "--", `before/${target}`, `after/${target}`],
        { cwd: work, encoding: "utf8", maxBuffer: 1 << 28 }
      );
      if (diff.status === 1) {
        const body = diff.stdout.slice(diff.stdout.indexOf("\n--- ") + 1);
        out += body.replace(`a/before/${target}`, `a/${target}`).replace(`b/after/${target}`, `b/${target}`);
      }
    }
    if (!out) {
      console.error(`surfer-import: ${patchRel}: nothing of it is left to apply`);
      return false;
    }
    fs.writeFileSync(patchPath, out + created);
    // Surfer applies the new patch on top of this state in the next round.
    for (const target of targets) {
      resetTarget(before, target);
    }
    const notes = [
      entry.droppedUpstream.length && `${entry.droppedUpstream.length} hunks upstream dropped`,
      entry.fuzzed.length && `${entry.fuzzed.length} placed with fuzz`,
      entry.skipped.length && `${entry.skipped.length} skipped (acknowledged)`,
      entry.keptOld.length && `${entry.keptOld.length} kept from the previous version (acknowledged)`,
    ].filter(Boolean);
    console.log(
      `surfer-import: ${patchRel}: ${entry.kept} hunks kept in their previous shape, ${entry.exact} placed exactly, ` +
        `${entry.whitespace} ignoring whitespace${notes.length ? `; ${notes.join(", ")}` : ""}`
    );
    return true;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Import steps that run before Surfer edit some engine files too (ffprefs adds
 * `#include zen.js` to firefox.js). stateBefore() rebuilds a file from
 * Firefox's tree, so a file reset from it loses those edits: the steps run
 * again once Surfer is done.
 */
const PREPARED = { "browser/app/profile/firefox.js": ["npm", ["run", "ffprefs"]] };
const prepare = new Set();

function resetTarget(dir, target) {
  fs.copyFileSync(path.join(dir, target), path.join(engineDir, target));
  if (PREPARED[target]) {
    prepare.add(target);
  }
}

function rerunPreparation() {
  for (const target of prepare) {
    const [command, args] = PREPARED[target];
    const result = spawnSync(command, args, {
      cwd: root,
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    if (result.status !== 0) {
      console.error(`surfer-import: \`${command} ${args.join(" ")}\` failed:\n${result.stdout}${result.stderr}`);
      return false;
    }
    console.log(`surfer-import: ${target} was reset, ran \`${command} ${args.join(" ")}\` again`);
  }
  return true;
}

/**
 * A patch that creates files cannot be applied again once Surfer fails to
 * revert it (an earlier round put a file it edits back to its state before
 * it): the files it created are still in engine/ and `git apply` refuses to
 * overwrite them. Removes those files, when Firefox's tree does not have
 * them, and takes its edits out of the files it edits, so the next round
 * applies the patch as it is instead of rewriting it.
 */
function clearCreatedFiles(patchRel, output) {
  const patchPath = path.join(root, patchRel);
  const text = fs.readFileSync(patchPath, "utf8");
  const existing = new Set(
    [...output.matchAll(/error: (\S+): already exists in working directory/g)].map(m => m[1])
  );
  const stale = createdFiles(text).filter(
    file =>
      existing.has(file) &&
      spawnSync("git", ["ls-files", "--error-unmatch", "--", file], { cwd: engineDir }).status !== 0
  );
  if (!stale.length) {
    return false;
  }
  for (const file of stale) {
    fs.rmSync(path.join(engineDir, file), { force: true });
  }
  const { edits } = splitCreated(text);
  const work = tmpDir("pm-created-");
  try {
    const editsFile = path.join(work, "edits.patch");
    fs.writeFileSync(editsFile, edits);
    const reverse = args =>
      spawnSync("git", ["apply", ...args, "--ignore-space-change", "--ignore-whitespace", editsFile], {
        cwd: engineDir,
      }).status === 0;
    // Still applied: take only its own lines out, keep everything else.
    if (reverse(["--check", "-R"])) {
      reverse(["-R"]);
    } else if (!reverse(["--check"])) {
      const targets = targetsOf(resolveTargets(edits));
      stateBefore(patchPath, targets, work);
      for (const target of targets.filter(t => fs.existsSync(path.join(work, t)))) {
        resetTarget(work, target);
      }
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log(`surfer-import: ${patchRel}: removed ${stale.length} files an earlier apply left in engine/`);
  return true;
}

function writeReport() {
  fs.mkdirSync(path.dirname(reportFile), { recursive: true });
  fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
}

const rewritten = new Set(
  fs.existsSync(listFile)
    ? fs.readFileSync(listFile, "utf8").split(/\r?\n/).filter(Boolean)
    : []
);

function currentRecords() {
  return patchRecords(
    listFiles(srcDir, f => f.endsWith(".patch")).map(file => ({
      rel: path.relative(root, file).split(path.sep).join("/"),
      text: fs.readFileSync(file, "utf8"),
    }))
  );
}

/** The last import's records, or, before the first one, previousRef()'s. */
function previousRecords() {
  if (fs.existsSync(recordFile)) {
    return JSON.parse(fs.readFileSync(recordFile, "utf8"));
  }
  const ref = previousRef();
  if (!ref) {
    return {};
  }
  const names = (runGit("ls-tree", "-r", "--name-only", ref, "--", "src").stdout ?? "")
    .split("\n")
    .filter(name => name.endsWith(".patch"));
  return patchRecords(names.map(rel => ({ rel, text: gitText(`${ref}:${rel}`) ?? "" })));
}

/**
 * Puts every engine file a deleted or changed src/ patch touched back to
 * Firefox's copy (or removes it, when the patch created it), so Surfer
 * applies today's patches to it from scratch.
 */
function resetStaleTargets() {
  const stale = staleTargets(previousRecords(), currentRecords());
  if (!stale.length) {
    return;
  }
  const inFirefox = new Set(
    (spawnSync("git", ["ls-tree", "-r", "--name-only", "HEAD", "--", ...stale], {
      cwd: engineDir,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    }).stdout ?? "")
      .split("\n")
      .filter(Boolean)
  );
  const tracked = stale.filter(file => inFirefox.has(file));
  if (tracked.length) {
    const checkout = spawnSync("git", ["checkout", "HEAD", "--", ...tracked], {
      cwd: engineDir,
      encoding: "utf8",
    });
    if (checkout.status !== 0) {
      throw new Error(`surfer-import: could not reset ${tracked.join(", ")}:\n${checkout.stderr}`);
    }
  }
  for (const file of stale.filter(f => !inFirefox.has(f))) {
    fs.rmSync(path.join(engineDir, file), { force: true });
  }
  console.log(
    `surfer-import: reset ${stale.length} engine files that changed or removed patches touched:\n` +
      stale.map(file => `  ${file}`).join("\n")
  );
}

resetStaleTargets();

const cleared = new Set();
for (let round = 0; round < MAX_ROUNDS; round++) {
  const { ok, output } = runSurfer();
  if (ok) {
    process.stdout.write(output);
    if (!rerunPreparation()) {
      writeReport();
      process.exit(1);
    }
    fs.writeFileSync(listFile, [...rewritten].sort().join("\n") + (rewritten.size ? "\n" : ""));
    fs.mkdirSync(path.dirname(recordFile), { recursive: true });
    fs.writeFileSync(recordFile, `${JSON.stringify(currentRecords(), null, 1)}\n`);
    console.log(`surfer-import: done, ${rewritten.size} patches adapted to this engine`);
    writeReport();
    process.exit(0);
  }
  const bad = failingPatch(output);
  if (!bad) {
    process.stdout.write(output);
    writeReport();
    process.exit(1);
  }
  if (!cleared.has(bad) && clearCreatedFiles(bad, output)) {
    cleared.add(bad);
    continue;
  }
  if (bad.startsWith("src/peppermint/")) {
    // Peppermint's own patches are written for this engine: fix them by hand.
    process.stdout.write(output);
    console.error(`surfer-import: ${bad} is Peppermint's own patch and does not apply; fix it`);
    writeReport();
    process.exit(1);
  }
  console.log(`surfer-import: ${bad} does not apply to this engine, adapting`);
  if (!regenerate(bad)) {
    process.stdout.write(output);
    console.error(`surfer-import: could not adapt ${bad}`);
    writeReport();
    process.exit(1);
  }
  rewritten.add(bad);
}
console.error("surfer-import: gave up after too many rounds");
writeReport();
process.exit(1);
