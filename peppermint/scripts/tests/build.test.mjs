// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildArgs,
  defaultJobs,
  fastObjdir,
  newestArtifact,
  profileName,
} from "../build.mjs";
import { median, parseArgs, summarize } from "../perf-ui.mjs";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);
const read = file => fs.readFileSync(path.resolve(root, file), "utf8");

test("local builds get a job count that fits the machine", () => {
  assert.equal(defaultJobs(10, 16 * 1024 ** 3), 4);
  assert.equal(defaultJobs(4, 64 * 1024 ** 3), 2);
  assert.deepEqual(buildArgs(["-j", "3"], {}), ["build", "-j", "3"]);
  assert.deepEqual(buildArgs([], { CI: "true" }), ["build"]);
  assert.deepEqual(buildArgs([], { PM_BUILD_JOBS: "5" }), ["build", "-j", "5"]);
});

test("optimized builds never share the development object directory", () => {
  assert.equal(fastObjdir(""), path.join(root, "obj-fast"));
  const usual = "mk_add_options MOZ_OBJDIR=/builds/obj\n";
  assert.throws(() => fastObjdir(usual), /PM_OBJDIR/);
  assert.equal(
    fastObjdir(
      `${usual}test -z "$PM_OBJDIR" || mk_add_options MOZ_OBJDIR="$PM_OBJDIR"\n`
    ),
    "/builds/obj-fast"
  );
  assert.match(read(".gitignore"), /^obj-fast\/$/m);
});

test(
  "build-macos.sh --package-only packages the newest build there is",
  { skip: process.platform === "win32" },
  t => {
    const dir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "pm-package-"))
    );
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const write = (file, text, mode = 0o644) => {
      const target = path.join(dir, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text, { mode });
    };
    const addBuild = (objdir, minute) => {
      write(`${objdir}/build/application.ini`, "");
      write(`${objdir}/dist/peppermint/Peppermint.app/name`, objdir);
      const time = new Date(2026, 0, 1, 0, minute);
      fs.utimesSync(
        path.join(dir, objdir, "build/application.ini"),
        time,
        time
      );
    };
    // Stands in for mach and codesign: the image is the name of the build.
    write(
      "engine/mach",
      '#!/bin/sh\nif [ "$1" = python ]; then cat "$6/Peppermint.app/name" > "$7"; fi\n',
      0o755
    );
    write("bin/codesign", "#!/bin/sh\n", 0o755);
    for (const file of [
      "scripts/build-macos.sh",
      "peppermint/scripts/build.mjs",
      "surfer.json",
    ]) {
      write(file, read(file), 0o755);
    }
    write(
      "mozconfig",
      `mk_add_options MOZ_OBJDIR=${dir}/obj\ntest -z "$PM_OBJDIR" || mk_add_options MOZ_OBJDIR="$PM_OBJDIR"\n`
    );
    const run = (...options) => {
      fs.rmSync(path.join(dir, "dist"), { recursive: true, force: true });
      const env = {
        ...process.env,
        PATH: `${dir}/bin:${process.env.PATH}`,
        ZEN_RELEASE: "",
      };
      const { status, stderr } = spawnSync(
        "bash",
        ["scripts/build-macos.sh", "--package-only", ...options],
        { cwd: dir, env, encoding: "utf8" }
      );
      const images = fs.existsSync(path.join(dir, "dist"))
        ? fs
            .readdirSync(path.join(dir, "dist"))
            .map(name => [name, read(path.join(dir, "dist", name))])
        : [];
      return { status, stderr, images };
    };

    const none = run();
    assert.equal(none.status, 1);
    assert.match(none.stderr, /no build to package/);

    addBuild("obj", 1);
    assert.deepEqual(run().images, [["Peppermint-dev.dmg", "obj"]]);
    addBuild("obj-fast", 2);
    assert.deepEqual(run().images, [["Peppermint.dmg", "obj-fast"]]);
    assert.deepEqual(run("--dev").images, [["Peppermint-dev.dmg", "obj"]]);
    addBuild("obj", 3);
    assert.deepEqual(run().images, [["Peppermint-dev.dmg", "obj"]]);
  }
);

test("the newest profile that still exists is used", () => {
  const artifacts = [
    { id: 1, created_at: "2026-12-01T00:00:00Z", expired: false },
    { id: 2, created_at: "2026-12-03T00:00:00Z", expired: true },
    { id: 3, created_at: "2026-12-02T00:00:00Z", expired: false },
  ];
  assert.equal(newestArtifact({ artifacts }).id, 3);
  assert.equal(newestArtifact({ artifacts: [] }), null);
});

test("local builds look for the profile under the name CI gives it", () => {
  const firefox = { version: "162.0", candidate: "162.0.1" };
  assert.equal(
    profileName(firefox, "darwin", "arm64"),
    "peppermint-pgo-ff162.0.1-macos-aarch64"
  );
  assert.equal(
    profileName({ version: "162.0" }, "darwin", "x64"),
    "peppermint-pgo-ff162.0-macos-x86_64"
  );
  assert.equal(profileName(firefox, "linux", "x64"), null);
  assert.ok(
    read(".github/workflows/peppermint-macos-build.yml").includes(
      "name: peppermint-pgo-ff${{ needs.profile-key.outputs.firefox }}-macos-${{ matrix.arch }}"
    )
  );
});

test("the macOS release uses a PGO profile and survives without one", () => {
  const workflow = read(".github/workflows/peppermint-macos-build.yml");
  const job = name =>
    workflow.split(new RegExp(`^  ${name}:$`, "m"))[1].split(/^  \S.*:$/m)[0];
  const build = job("cross-build");
  assert.ok(!/ZEN_GA_DISABLE_PGO: /.test(build), "PGO is not turned off");
  assert.match(build, /echo "ZEN_GA_DISABLE_PGO=1" >> "\$GITHUB_ENV"/);
  assert.match(
    build,
    /if: \$\{\{ !cancelled\(\)/,
    "it runs if training failed"
  );
  assert.match(job("instrumented"), /continue-on-error: true/);
  assert.match(job("train"), /allow-failure: true/);
  // The folder the workflow fills is the one the build reads.
  assert.match(read("configs/macos/mozconfig"), /artifact\/merged\.profdata/);
});

test("every macOS release job gets the SDK from Zen's fetch script", () => {
  // Apple removes the SDK that Firefox's own bootstrap is pinned to.
  const workflow = read(".github/workflows/peppermint-macos-build.yml");
  assert.match(workflow, /python3 scripts\/fetch_macos_sdk\.py/);
  assert.match(workflow, /uses: \.\/\.github\/actions\/peppermint-mac-sdk/);
  for (const needs of [
    "[mac-sdk, profile-key]",
    "[mac-sdk, profile-key, train]",
  ]) {
    assert.ok(workflow.includes(`needs: ${needs}`), needs);
  }
  assert.match(
    read(".github/actions/peppermint-setup/action.yml"),
    /if: inputs\.platform == 'darwin'\n\s+uses: \.\/\.github\/actions\/peppermint-mac-sdk/
  );
});

test("CI builds have swap space, which freeing the disk removes", () => {
  const steps = read(".github/actions/peppermint-setup/action.yml");
  const freed = steps.indexOf("jlumbroso/free-disk-space");
  assert.ok(freed > 0 && steps.indexOf("sudo swapon") > freed);
});

test("the UI timings report the median and the worst case", () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.deepEqual(
    summarize([
      { response: 10, stalls: [16, 40], gaps: [] },
      { response: 30, stalls: [16], gaps: [17, 20] },
    ]),
    {
      response: { median: 20, worst: 30 },
      stall: { median: 28, worst: 40 },
      gap: { median: 10, worst: 20 },
    }
  );
  assert.deepEqual(parseArgs(["--app", "a", "--app", "b", "--launches", "1"]), {
    apps: ["a", "b"],
    launches: 1,
    json: null,
    profile: null,
  });
  assert.throws(() => parseArgs(["--what"]), /Unknown option/);
});
