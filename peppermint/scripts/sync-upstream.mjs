// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Merge zen-browser/desktop (upstream/dev) into a Peppermint sync branch.
 *
 *   node peppermint/scripts/sync-upstream.mjs [--base mine] [--check-import]
 *                                             [--download] [--push] [--pr]
 *                                             [--report <file.json>]
 *
 * 1. fetch upstream/dev and branch sync/upstream-<date> off --base
 * 2. merge it; the drivers registered by setup-git.mjs resolve surfer.json,
 *    package-lock.json and configs/branding on their own
 * 3. resolve what is still mechanical: deliberate deletions, adapted compat
 *    patches (upstream's copy wins, `npm run import` re-adapts it), lockfile
 * 4. commit the merge, optionally run `npm run import` to prove that every
 *    overlay patch still applies, push, and open a pull request that also
 *    says whether upstream wired a removed feature back in
 *    (peppermint/removed-features.json)
 *
 * Anything else that conflicts is a real decision: the merge is aborted and the
 * conflicting paths are printed.
 *
 * --download fetches the Firefox source after the merge (which can move the
 * pinned version) and before the import check, for a fresh checkout such as
 * CI's. --report writes the outcome as JSON for .github/workflows/
 * sync-zen-firefox.yml: { status: "up-to-date" | "merged" | "conflicts" |
 * "download-failed" | "import-failed", branch, behind, conflicts, pr }.
 *
 * Exit codes: 0 merged or nothing to do, 2 conflicts, 3 import failed,
 * 4 download failed.
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findViolations, loadManifest } from "./removed-features.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
};

function git(...a) {
  return execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
}

function tryGit(...a) {
  const r = spawnSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

function run(cmd, cmdArgs, options = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: "inherit", ...options });
  return r.status === 0;
}

const owned = JSON.parse(fs.readFileSync(path.join(root, "peppermint", "owned-paths.json"), "utf8"));
const base = option("--base", "mine");
const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const branch = `sync/upstream-${stamp}`;
const reportFile = option("--report", null);

function finish(code, report) {
  if (reportFile) {
    fs.writeFileSync(reportFile, `${JSON.stringify({ branch, ...report }, null, 2)}\n`);
  }
  process.exit(code);
}

if (git("status", "--porcelain")) {
  console.error("sync-upstream: the working tree has uncommitted changes");
  process.exit(1);
}
run("node", ["peppermint/scripts/setup-git.mjs"]);
git("fetch", "--no-tags", "upstream", "+refs/heads/dev:refs/remotes/upstream/dev");

if (tryGit("merge-base", "--is-ancestor", "upstream/dev", base).ok) {
  console.log(`sync-upstream: ${base} already contains upstream/dev`);
  finish(0, { status: "up-to-date", behind: 0 });
}

const behind = git("rev-list", "--count", `${base}..upstream/dev`);
git("checkout", "-B", branch, base);
console.log(`sync-upstream: merging ${behind} upstream commits into ${branch}`);
const merge = tryGit("merge", "--no-ff", "--no-commit", "upstream/dev");

function conflicts() {
  return git("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
}

if (!merge.ok) {
  const compat = fs.existsSync(path.join(root, owned.compatList))
    ? fs.readFileSync(path.join(root, owned.compatList), "utf8").split(/\r?\n/).filter(Boolean)
    : [];
  for (const file of conflicts()) {
    if (owned.deleted.includes(file)) {
      git("rm", "-q", "--", file);
    } else if (compat.includes(file) || owned.regenerated.includes(file)) {
      git("checkout", "--theirs", "--", file);
      git("add", "--", file);
    } else if (owned.ours.some(prefix => file.startsWith(prefix))) {
      git("checkout", "--ours", "--", file);
      git("add", "--", file);
    }
  }
  const left = conflicts();
  if (left.length) {
    git("merge", "--abort");
    git("checkout", base);
    console.error(`sync-upstream: ${left.length} conflicts need a human decision:`);
    left.forEach(f => console.error(`  ${f}`));
    finish(2, { status: "conflicts", behind: Number(behind), conflicts: left });
  }
}

// Identity fields and the lockfile are always re-derived from Zen's copies.
run("node", ["peppermint/scripts/merge-driver.mjs", "apply", "surfer"]);
run("node", ["peppermint/scripts/merge-driver.mjs", "apply", "lockfile"]);
if (!run("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"])) {
  console.warn("sync-upstream: could not refresh package-lock.json, review it by hand");
}
git("add", "-A", "surfer.json", "package-lock.json");

if (flag("--download") && !run("npm", ["run", "download"])) {
  git("merge", "--abort");
  git("checkout", base);
  console.error("sync-upstream: npm run download failed");
  finish(4, { status: "download-failed", behind: Number(behind) });
}

let importReport = "not run";
let compatSummary = "";
if (flag("--check-import")) {
  // The adapter re-bases Zen patches that fail on the pinned engine on their
  // versions from before this merge.
  const ok = run("npm", ["run", "import"], { env: { ...process.env, PM_PREV_REF: git("rev-parse", "HEAD") } });
  compatSummary = summarizeCompat();
  importReport = ok ? "passed" : "FAILED";
  const stale = git("status", "--porcelain", "--", "src", "peppermint");
  if (stale) {
    // Adapted compat patches are rewritten by the import; keep them.
    git("add", "-A", "src", "peppermint/compat-patches.txt");
  }
  if (!ok) {
    console.error(
      "sync-upstream: npm run import failed. A failed overlay patch means Zen changed lines Peppermint edits.\n" +
        "Fix the engine file and run `npm run pm:record -- <engine path> <feature>`."
    );
  }
}

/**
 * One line per Zen patch the import adapted to the pinned Firefox, from the
 * report surfer-import.mjs writes, for the pull request.
 */
function summarizeCompat() {
  const file = path.join(root, ".dotbuild", "peppermint-compat-report.json");
  if (!fs.existsSync(file)) {
    return "";
  }
  const { engine, patches } = JSON.parse(fs.readFileSync(file, "utf8"));
  const lines = Object.entries(patches).map(([patch, p]) => {
    const notes = [
      p.unplaced.length && `**${p.unplaced.length} unplaced**`,
      p.droppedUpstream.length && `${p.droppedUpstream.length} dropped by upstream`,
      p.fuzzed.length && `${p.fuzzed.length} fuzzed`,
      p.skipped.length && `${p.skipped.length} skipped (acked)`,
      p.keptOld.length && `${p.keptOld.length} kept from before (acked)`,
    ].filter(Boolean);
    return `  - \`${patch}\`${notes.length ? `: ${notes.join(", ")}` : ""}`;
  });
  return lines.length ? `- Zen patches adapted to Firefox ${engine}:\n${lines.join("\n")}\n` : "";
}

git("-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", `Merge upstream/dev into ${base} (${stamp})`);
console.log(`sync-upstream: committed on ${branch}, import check: ${importReport}`);
const removedSummary = summarizeRemoved();
console.log(removedSummary.trim());

/**
 * What the merge did to the features Peppermint removed for good: upstream
 * changes to their sources (unbuilt, so informational) and any file that
 * reaches one again (peppermint/scripts/tests/removed-features.test.mjs fails
 * until an overlay takes it out).
 */
function summarizeRemoved() {
  const manifest = loadManifest();
  const paths = Object.values(manifest.features).flatMap(f => f.paths.map(p => `src/${p}`));
  const touched = git("diff", "--name-only", "HEAD^1", "HEAD", "--", ...paths)
    .split("\n")
    .filter(Boolean);
  let violations;
  try {
    violations = findViolations(manifest);
  } catch (error) {
    violations = [`could not check: ${error.message.split("\n")[0]}`];
  }
  const lines = [
    `- removed features: ${touched.length} upstream changes to their unbuilt sources`,
    ...violations.map(v => `  - **reaches a removed feature again**: \`${v}\``),
  ];
  return `${lines.join("\n")}\n`;
}

let prUrl = null;
if (flag("--push")) {
  const origin = git("remote", "get-url", "--push", "origin").toLowerCase();
  if (origin.includes("zen-browser/desktop")) {
    console.error(`sync-upstream: refusing to push, origin is ${origin}`);
    process.exit(1);
  }
  git("push", "--force-with-lease", "origin", branch);
  if (flag("--pr")) {
    const body =
      `Automated merge of zen-browser/desktop \`dev\` (${behind} commits).\n\n` +
      `- import check: **${importReport}**\n` +
      "- surfer.json, package-lock.json and branding were resolved by the merge drivers\n" +
      "- review any file under `src/` listed in `peppermint/compat-patches.txt`: those are Zen patches re-adapted to the pinned Firefox\n" +
      compatSummary +
      removedSummary;
    // A second run on the same day finds the pull request already open.
    const pr = spawnSync(
      "gh",
      ["pr", "create", "--base", base, "--head", branch, "--title", `Merge upstream Zen (${stamp})`, "--body", body],
      { cwd: root, encoding: "utf8" }
    );
    prUrl = (pr.stdout ?? "").trim().split("\n").pop() || null;
    if (pr.status !== 0) {
      console.warn(`sync-upstream: no new pull request: ${(pr.stderr ?? "").trim()}`);
    }
  }
}
finish(importReport === "FAILED" ? 3 : 0, {
  status: importReport === "FAILED" ? "import-failed" : "merged",
  behind: Number(behind),
  pr: prUrl,
});
