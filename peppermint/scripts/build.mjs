// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * `npm run build` with a job count that fits the machine.
 *
 * A Firefox build runs one compile job per core, and the Rust style crate
 * alone can take several GB. On a laptop with 16 GB that exhausts memory and
 * can take the whole system down, so locally the default is one job per 4 GB
 * of RAM (and two cores left free), at a lower priority. CI (the CI variable)
 * keeps surfer's default of every core.
 *
 *   npm run build [-- <surfer build options>]
 *
 * PM_BUILD_JOBS=<n> overrides the count. An explicit -j / --jobs is kept.
 *
 *   npm run build:fast [-- <surfer build options>]
 *
 * builds the app the way a release does: link-time optimization, a PGO profile
 * and the CPU's own instructions. It takes much longer than a development
 * build and has no tests, so it lives in its own object directory (the usual
 * one plus "-fast") and is meant for the copy you install and use. The profile
 * comes from the last macOS release build in CI for the same Firefox version;
 * without one the build goes on with link-time optimization only.
 *
 * `--fast --print-env` prints the variables of that build for a shell to eval,
 * so a later `mach package` reads the same configuration.
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const GB_PER_JOB = 4;
const CORES_LEFT_FREE = 2;
const NICENESS = 10;
const PROFILE_FILES = ["merged.profdata", "en-US.log"];
const OBJDIR_LINE =
  'test -z "$PM_OBJDIR" || mk_add_options MOZ_OBJDIR="$PM_OBJDIR"';

export function defaultJobs(
  cpus = os.cpus().length,
  totalMemory = os.totalmem()
) {
  const byMemory = Math.floor(totalMemory / 1024 ** 3 / GB_PER_JOB);
  return Math.max(2, Math.min(cpus - CORES_LEFT_FREE, byMemory));
}

export function buildArgs(argv, env = process.env) {
  const args = ["build", ...argv];
  const hasJobs = argv.some(
    arg => arg === "-j" || arg === "--jobs" || /^-j\d+$/.test(arg)
  );
  if (hasJobs || (env.CI && !env.PM_BUILD_JOBS)) {
    return args;
  }
  const jobs = parseInt(env.PM_BUILD_JOBS, 10) || defaultJobs();
  return [...args, "-j", String(jobs)];
}

/**
 * The object directory of optimized builds, next to the usual one.
 *
 * @param {string} mozconfig - The local, untracked mozconfig; "" for none
 * @returns {string}
 */
export function fastObjdir(mozconfig) {
  const lines = mozconfig.match(/^mk_add_options MOZ_OBJDIR=.*$/gm);
  if (!lines) {
    return path.join(root, "obj-fast");
  }
  // It is read after configs/common/mozconfig, so it has to give way itself.
  if (!mozconfig.includes("PM_OBJDIR")) {
    throw new Error(
      `mozconfig sets MOZ_OBJDIR for every build. Add this line after it:\n${OBJDIR_LINE}`
    );
  }
  const usual = lines.at(-1).split("=")[1].replaceAll('"', "").trim();
  return `${usual.replace(/\/$/, "")}-fast`;
}

/**
 * The name peppermint-macos-build.yml gives the profile of a Firefox version.
 *
 * @param {{version: string, candidate?: string}} firefox - From surfer.json
 * @param {string} [platform]
 * @param {string} [arch]
 * @returns {string|null} null where CI makes no profile
 */
export function profileName(
  firefox,
  platform = process.platform,
  arch = process.arch
) {
  if (platform !== "darwin") {
    return null;
  }
  const cpu = arch === "arm64" ? "aarch64" : "x86_64";
  return `peppermint-pgo-ff${firefox.candidate || firefox.version}-macos-${cpu}`;
}

/**
 * @param {{artifacts: object[]}} listing - GitHub's list of artifacts
 * @returns {object|null} The newest one that can still be downloaded
 */
export function newestArtifact({ artifacts }) {
  return (
    artifacts
      .filter(artifact => !artifact.expired)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
  );
}

function hasProfile(dir) {
  return PROFILE_FILES.every(
    name => fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.size
  );
}

/**
 * Finds the profile for this Firefox version, from an earlier build or from
 * CI (needs the GitHub command line tool, signed in).
 *
 * @param {boolean} download - Whether to look in CI
 * @returns {string|null} Its folder
 */
function findProfile(download) {
  const readJSON = name =>
    JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
  const name = profileName(readJSON("surfer.json").version);
  if (!name) {
    return null;
  }
  const dir = path.join(root, ".dotbuild", "pgo", name);
  if (hasProfile(dir) || !download) {
    return hasProfile(dir) ? dir : null;
  }
  const repo = readJSON("package.json").repository.url.match(
    /github\.com\/(.+?)(?:\.git)?$/
  )[1];
  const gh = args =>
    execFileSync("gh", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
    const artifact = newestArtifact(
      JSON.parse(gh(["api", `repos/${repo}/actions/artifacts?name=${name}`]))
    );
    if (!artifact) {
      console.error(`build: CI has no PGO profile named ${name} yet`);
      return null;
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const run = String(artifact.workflow_run.id);
    gh(["run", "download", run, "--repo", repo, "--name", name, "--dir", dir]);
    console.error(`build: downloaded the PGO profile ${name}`);
  } catch (error) {
    console.error(
      `build: could not get the PGO profile: ${(error.stderr || error.message).trim()}`
    );
  }
  return hasProfile(dir) ? dir : null;
}

/**
 * The variables configs/common/mozconfig reads for an optimized build.
 *
 * @param {boolean} building - false to describe the last build: a profile that
 *   CI made since then was not part of it
 * @returns {{[name: string]: string}}
 */
function fastEnv(building) {
  const local = path.join(root, "mozconfig");
  const objdir = fastObjdir(
    fs.existsSync(local) ? fs.readFileSync(local, "utf8") : ""
  );
  const profile = findProfile(building);
  if (!profile && building) {
    console.error(
      "build: no PGO profile, so this build only has link-time optimization. " +
        "Run the Peppermint macOS build workflow once to make one."
    );
  }
  return {
    PM_OPTIMIZED: "1",
    PM_OBJDIR: objdir,
    ...(profile && { PM_PGO_DIR: profile }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = process.argv.slice(2);
  const fast = options.includes("--fast");
  const printEnv = options.includes("--print-env");
  const env = fast ? fastEnv(!printEnv) : {};
  if (fast && printEnv) {
    for (const [name, value] of Object.entries(env)) {
      console.log(`export ${name}='${value.replaceAll("'", `'\\''`)}'`);
    }
    process.exit(0);
  }
  const args = buildArgs(options.filter(option => option !== "--fast"));
  console.log(`build: surfer ${args.join(" ")}${fast ? " (optimized)" : ""}`);
  if (process.env.PM_BUILD_DRY_RUN) {
    process.exit(0);
  }
  try {
    os.setPriority(NICENESS);
  } catch {
    // A lower priority is a courtesy, not a requirement.
  }
  const child = spawn(path.join(root, "node_modules/.bin/surfer"), args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}
