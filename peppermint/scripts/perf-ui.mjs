// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Times the browser UI of a built or installed Peppermint, to compare builds.
 *
 *   npm run pm:perf -- [--app <Peppermint.app or binary>] [--app <another>]
 *                      [--launches <n>] [--json <file>] [--profile <file>]
 *
 * --profile records the actions of the last app with the Gecko profiler, for
 * profiler.firefox.com. The profiler slows them down: do not compare timings
 * from such a run.
 *
 * It opens a visible window for about a minute per app: headless rendering
 * skips the GPU, so it would miss half of what people see. The profile is a
 * throwaway one with three spaces and forty tabs of local pages; the real
 * profile is never read. With several --app the launches alternate, so load
 * from other programs hits every app alike.
 *
 * For each action it reports, as median and worst case:
 *   response  how long the first frame after the action took
 *   stall     the longest time the main thread went without a frame
 *   gap       the longest time the screen went without a new frame; a one-pixel
 *             animation keeps frames coming, so an idle moment is not a gap
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_APP = "/Applications/Peppermint.app";
const TABS = 40;
const LOADED_TABS = 10;
const SPACES = 3;
const START_TIMEOUT_MS = 60000;
const SCRIPT_TIMEOUT_MS = 60000;

const PREFS = {
  "app.update.disabledForTesting": true,
  "browser.aboutwelcome.enabled": false,
  "browser.sessionstore.resume_from_crash": true,
  "browser.shell.checkDefaultBrowser": false,
  "browser.startup.page": 3,
  "browser.tabs.warnOnClose": false,
  "browser.warnOnQuit": false,
  "datareporting.policy.dataSubmissionPolicyBypassNotification": true,
  "extensions.update.enabled": false,
  "marionette.port": 0,
  "peppermint.features.tour.enabled": false,
  "peppermint.janitor.prompted": true,
  "peppermint.update.enabled": false,
  // Marionette's own test prefs would change what is being measured.
  "remote.prefs.recommended": false,
  // The machine's battery or load must not switch the mode on mid-run.
  "zen.underpowered.auto-on-battery": false,
  "zen.underpowered.auto-on-resources": false,
  "zen.welcome-screen.seen": true,
};

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) {
    return null;
  }
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * @param {{response: number, stalls: number[], gaps: number[]}[]} samples
 * @returns {{[name: string]: {median: number, worst: number}}} In milliseconds,
 *   the longest stall and gap of each sample
 */
export function summarize(samples) {
  const stats = values => ({
    median: median(values),
    worst: Math.max(...values),
  });
  return {
    response: stats(samples.map(sample => sample.response)),
    stall: stats(samples.map(sample => Math.max(0, ...sample.stalls))),
    gap: stats(samples.map(sample => Math.max(0, ...sample.gaps))),
  };
}

export function parseArgs(argv) {
  const options = { apps: [], launches: 3, json: null, profile: null };
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i + 1];
    switch (argv[i]) {
      case "--app":
        options.apps.push(value);
        i++;
        break;
      case "--launches":
        options.launches = Math.max(1, parseInt(value, 10) || 3);
        i++;
        break;
      case "--json":
      case "--profile":
        options[argv[i].slice(2)] = value;
        i++;
        break;
      default:
        throw new Error(`Unknown option ${argv[i]}`);
    }
  }
  if (!options.apps.length) {
    options.apps.push(DEFAULT_APP);
  }
  return options;
}

function binaryOf(app) {
  if (!app.endsWith(".app") && !app.endsWith(".app/")) {
    return app;
  }
  return path.join(app, "Contents/MacOS/peppermint");
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A page with enough boxes and text to lay out and paint like a real one. */
function page(index) {
  const hue = (index * 37) % 360;
  const cards = Array.from(
    { length: 60 },
    (_, i) =>
      `<article><h2>Card ${i}</h2><p>${"Lorem ipsum dolor sit amet. ".repeat(6)}</p></article>`
  ).join("");
  return `<!DOCTYPE html><meta charset="utf-8"><title>Page ${index}</title><style>
body{margin:0;font:15px system-ui;background:hsl(${hue} 40% 96%)}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;padding:24px}
article{background:#fff;border-radius:12px;padding:16px;box-shadow:0 2px 12px #0002}
</style><main>${cards}</main>`;
}

async function servePages() {
  const server = http.createServer((request, response) => {
    if (request.url === "/favicon.ico") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(page(parseInt(request.url.slice(1), 10) || 0));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/** The few Marionette commands needed: `<length>:<json>` over a socket. */
class Marionette {
  #socket;
  #buffer = Buffer.alloc(0);
  #pending = new Map();
  #nextId = 1;
  #greeted = null;

  static async connect(port) {
    const client = new Marionette();
    await new Promise((resolve, reject) => {
      client.#greeted = resolve;
      client.#socket = net.connect(port, "127.0.0.1");
      client.#socket.on("data", data => client.#receive(data));
      client.#socket.on("error", reject);
      client.#socket.on("close", () => {
        for (const { reject: fail } of client.#pending.values()) {
          fail(new Error("The browser closed the connection"));
        }
        client.#pending.clear();
      });
    });
    await client.send("WebDriver:NewSession");
    await client.send("WebDriver:SetTimeouts", { script: SCRIPT_TIMEOUT_MS });
    await client.send("Marionette:SetContext", { value: "chrome" });
    return client;
  }

  #receive(data) {
    this.#buffer = Buffer.concat([this.#buffer, data]);
    for (;;) {
      const colon = this.#buffer.indexOf(":");
      if (colon < 0) {
        return;
      }
      const length = parseInt(this.#buffer.subarray(0, colon).toString(), 10);
      const end = colon + 1 + length;
      if (this.#buffer.length < end) {
        return;
      }
      const message = JSON.parse(
        this.#buffer.subarray(colon + 1, end).toString()
      );
      this.#buffer = this.#buffer.subarray(end);
      if (!Array.isArray(message)) {
        this.#greeted();
        continue;
      }
      const [, id, error, result] = message;
      const waiting = this.#pending.get(id);
      this.#pending.delete(id);
      if (error) {
        waiting?.reject(new Error(`${error.error}: ${error.message}`));
      } else {
        waiting?.resolve(result);
      }
    }
  }

  send(name, parameters = {}) {
    const id = this.#nextId++;
    const text = JSON.stringify([0, id, name, parameters]);
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#socket.write(`${Buffer.byteLength(text)}:${text}`);
    });
  }

  /**
   * Runs an async function in the browser window.
   *
   * @param {Function} body - Self-contained; gets `args` and the helpers below
   * @param {...any} args
   */
  async run(body, ...args) {
    const script = `
      const done = arguments[arguments.length - 1];
      const args = Array.from(arguments).slice(0, -1);
      const win = window;
      const { gBrowser, gZenWorkspaces, gZenUIManager, gURLBar } = win;
      const sleep = ms => new Promise(r => win.setTimeout(r, ms));
      const frame = () => new Promise(r => win.requestAnimationFrame(() => r()));
      const event = (target, type, timeout = 5000) => new Promise(r => {
        target.addEventListener(type, () => r(true), { once: true });
        win.setTimeout(() => r(false), timeout);
      });
      // Runs one action and records the frames until it settles.
      const measure = async action => {
        await sleep(120);
        await frame();
        const utils = win.windowUtils;
        const recording = utils.startFrameTimeRecording();
        const start = win.performance.now();
        ChromeUtils.addProfilerMarker("PerfAction");
        const stalls = [];
        let last = start;
        let running = true;
        const tick = () => {
          const now = win.performance.now();
          stalls.push(now - last);
          last = now;
          if (running) {
            win.requestAnimationFrame(tick);
          }
        };
        win.requestAnimationFrame(tick);
        const settled = action();
        await frame();
        await frame();
        const response = win.performance.now() - start;
        await settled;
        await frame();
        running = false;
        return { response, stalls, gaps: utils.stopFrameTimeRecording(recording) };
      };
      (${body})(...args).then(
        value => done({ value }),
        error => done({ error: String(error) + "\\n" + error?.stack })
      );`;
    const { value } = await this.send("WebDriver:ExecuteAsyncScript", {
      script,
      args,
      sandbox: "system",
      newSandbox: true,
    });
    if (value?.error) {
      throw new Error(value.error);
    }
    return value?.value;
  }
}

class Browser {
  #binary;
  #profile;
  #child = null;
  client = null;

  constructor(app) {
    this.#binary = binaryOf(app);
    if (!fs.existsSync(this.#binary)) {
      throw new Error(`No browser at ${this.#binary}`);
    }
    this.#profile = fs.mkdtempSync(path.join(os.tmpdir(), "peppermint-perf-"));
    fs.writeFileSync(
      path.join(this.#profile, "user.js"),
      Object.entries(PREFS)
        .map(
          ([name, value]) => `user_pref("${name}", ${JSON.stringify(value)});`
        )
        .join("\n")
    );
  }

  get pid() {
    return this.#child.pid;
  }

  async start() {
    const portFile = path.join(this.#profile, "MarionetteActivePort");
    fs.rmSync(portFile, { force: true });
    this.#child = spawn(
      this.#binary,
      ["--marionette", "--no-remote", "--profile", this.#profile],
      {
        stdio: "ignore",
        env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
      }
    );
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (!fs.existsSync(portFile)) {
      if (this.#child.exitCode !== null || Date.now() > deadline) {
        throw new Error(`${this.#binary} did not start`);
      }
      await sleep(50);
    }
    await sleep(100);
    const port = parseInt(fs.readFileSync(portFile, "utf8"), 10);
    this.client = await Marionette.connect(port);
    await this.client.run(async () => {
      await win.gZenStartup?.promiseInitialized;
      await win.delayedStartupPromise;
    });
  }

  async quit() {
    const exited = new Promise(resolve => this.#child.once("exit", resolve));
    this.client
      .run(async () => {
        win.setTimeout(
          () => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit),
          0
        );
      })
      .catch(() => {});
    const closed = await Promise.race([
      exited.then(() => true),
      sleep(15000).then(() => false),
    ]);
    if (!closed) {
      this.#child.kill("SIGKILL");
      await exited;
    }
  }

  dispose() {
    if (this.#child?.exitCode === null) {
      this.#child.kill("SIGKILL");
    }
    fs.rmSync(this.#profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

/* The functions below run in the browser window, through Marionette.run. */
/* global win, gBrowser, gZenWorkspaces, gZenUIManager, gURLBar, Services, Ci,
   sleep, frame, event, measure, PathUtils */

async function setUp(origin, tabs, loaded, spaces) {
  const principal = Services.scriptSecurityManager.getSystemPrincipal();
  const perSpace = Math.ceil(tabs / spaces);
  const live = Math.ceil(loaded / spaces);
  for (let space = 0; space < spaces; space++) {
    if (space) {
      await gZenWorkspaces.createAndSaveWorkspace(`Perf ${space}`);
      await sleep(500);
    }
    const opened = [];
    for (let i = 0; i < perSpace; i++) {
      const lazy = i >= live;
      const index = space * perSpace + i;
      opened.push(
        gBrowser.addTab(`${origin}/${index}`, {
          triggeringPrincipal: principal,
          createLazyBrowser: lazy,
          ...(lazy && { lazyTabTitle: `Page ${index}` }),
        })
      );
    }
    const deadline = win.performance.now() + 15000;
    while (
      opened.slice(0, live).some(tab => tab.hasAttribute("busy")) &&
      win.performance.now() < deadline
    ) {
      await sleep(50);
    }
    gBrowser.selectedTab = opened[0];
    await sleep(300);
  }
  return gZenWorkspaces.allStoredTabs.length;
}

async function launchTimes() {
  const deadline = win.performance.now() + 15000;
  let info = Services.startup.getStartupInfo();
  while (!info.sessionRestored && win.performance.now() < deadline) {
    await sleep(100);
    info = Services.startup.getStartupInfo();
  }
  return {
    firstPaint: (info.firstPaint2 ?? info.firstPaint) - info.process,
    restored: info.sessionRestored - info.process,
  };
}

/**
 * The highest thread priority in the GPU process, where frames are drawn. macOS
 * gives an app's UI 46 or 47 and caps processes it does not see as UI at 31;
 * src/peppermint/frame-priority/ lifts that cap.
 */
function readDrawingPriority(pid) {
  if (process.platform !== "darwin") {
    return null;
  }
  const ps = (...args) =>
    spawnSync("/bin/ps", args, { encoding: "utf8" }).stdout.split("\n");
  const gpu = ps("-Ao", "pid=,ppid=,command=")
    .map(line => line.trim().split(/\s+/))
    .find(fields => fields[1] === String(pid) && fields.at(-1) === "gpu");
  if (!gpu) {
    return null;
  }
  // The state column is the priority and a letter for the policy, as in 46T.
  // Real-time threads (R) are not part of drawing.
  return Math.max(
    ...ps("-M", "-p", gpu[0]).map(line =>
      Number(line.match(/\s(\d+)T\s/)?.[1] ?? 0)
    )
  );
}

async function startProfiler() {
  await Services.profiler.StartProfiler(
    8 * 1024 * 1024,
    1,
    ["js", "cpu", "responsiveness"],
    ["GeckoMain", "Compositor", "Renderer"]
  );
}

async function saveProfile(file) {
  await Services.profiler.dumpProfileToFileAsync(file);
  await Services.profiler.StopProfiler();
}

async function measureActions() {
  win.focus();
  await sleep(1500);
  const startedAt = win.performance.now();
  for (let i = 0; i < 30; i++) {
    await frame();
  }
  const refresh = (win.performance.now() - startedAt) / 30;
  if (refresh > 40) {
    throw new Error(
      `The window is hidden or covered (${Math.round(refresh)} ms per frame): keep it visible`
    );
  }
  const ticker = win.document.createElement("div");
  ticker.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;z-index:9999;background:gray;pointer-events:none";
  win.document.documentElement.append(ticker);
  ticker.animate(
    [{ transform: "translateY(0)" }, { transform: "translateY(20px)" }],
    { duration: 1000, iterations: Infinity }
  );
  const results = {};
  const repeat = async (name, count, action) => {
    results[name] = [];
    for (let i = 0; i < count; i++) {
      results[name].push(await measure(() => action(i)));
    }
  };

  // Pages must be in memory, so the switch is timed and not a page load.
  const live = gBrowser.visibleTabs.filter(tab => tab.linkedPanel).slice(0, 3);
  const deadline = win.performance.now() + 10000;
  for (const tab of live) {
    gBrowser.selectedTab = tab;
    while (tab.hasAttribute("busy") && win.performance.now() < deadline) {
      await sleep(50);
    }
    await sleep(200);
  }
  if (live.length > 1) {
    await repeat("Tab switch", 20, async i => {
      const switched = event(gBrowser, "TabSwitchDone", 2000);
      gBrowser.selectedTab = live[i % live.length];
      await switched;
    });
  }
  await repeat("Space switch", 12, i =>
    gZenWorkspaces.changeWorkspaceShortcut(i % 2 ? -1 : 1)
  );
  await repeat("Sidebar toggle", 8, async () => {
    const toggled = event(win, "ZenCompactMode:Toggled", 3000);
    win.gZenCompactModeManager.toggle();
    await toggled;
  });
  await repeat("Address bar", 10, async i => {
    if (i % 2) {
      gURLBar._zenHandleUrlbarClose?.(false, false);
    } else {
      gZenUIManager.handleNewTab(false, false, "tab", true);
    }
    await sleep(350);
  });
  const other = win.openDialog(
    "about:blank",
    "_blank",
    "chrome,dialog=no,width=160,height=120,left=0,top=60"
  );
  await sleep(800);
  results["Window refocus"] = [];
  for (let i = 0; i < 6; i++) {
    other.focus();
    await sleep(400);
    results["Window refocus"].push(
      await measure(async () => {
        win.focus();
        await sleep(300);
      })
    );
  }
  other.close();
  ticker.remove();
  return { refresh, results };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const server = await servePages();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const runs = [];
  try {
    for (const app of options.apps) {
      const browser = new Browser(app);
      runs.push({ app, browser, launches: [], refresh: null, actions: {} });
      await browser.start();
      const tabs = await browser.client.run(
        setUp,
        origin,
        TABS,
        LOADED_TABS,
        SPACES
      );
      console.log(`${app}: ${tabs} tabs in ${SPACES} spaces`);
      const profiled = options.profile && app === options.apps.at(-1);
      if (profiled) {
        await browser.client.run(startProfiler);
      }
      const { refresh, results } = await browser.client.run(measureActions);
      if (profiled) {
        await browser.client.run(saveProfile, path.resolve(options.profile));
      }
      const run = runs.at(-1);
      run.refresh = refresh;
      for (const [name, samples] of Object.entries(results)) {
        run.actions[name] = summarize(samples);
      }
      run.drawingPriority = readDrawingPriority(browser.pid);
      await browser.quit();
    }
    for (let i = 0; i < options.launches; i++) {
      for (const { browser, launches } of runs) {
        await browser.start();
        launches.push(await browser.client.run(launchTimes));
        await browser.quit();
      }
    }
  } finally {
    server.close();
    for (const { browser } of runs) {
      browser.dispose();
    }
  }

  const ms = value => value.toFixed(1).padStart(9);
  for (const run of runs) {
    console.log(`\n${run.app} (${run.refresh.toFixed(1)} ms per frame), in ms`);
    const columns = ["response", "stall", "gap"];
    console.log(
      `${"".padEnd(16)}${columns.map(name => `${name.padStart(9)}${"worst".padStart(9)}`).join("")}`
    );
    for (const [name, result] of Object.entries(run.actions)) {
      console.log(
        `${name.padEnd(16)}${columns.map(column => ms(result[column].median) + ms(result[column].worst)).join("")}`
      );
    }
    for (const [key, label] of [
      ["firstPaint", "First window"],
      ["restored", "Tabs restored"],
    ]) {
      const values = run.launches.map(launch => launch[key]);
      console.log(
        `${label.padEnd(16)}${ms(median(values))}${ms(Math.max(...values))}`
      );
    }
    if (run.drawingPriority) {
      const low =
        run.drawingPriority <= 31 ? " (same as any background job)" : "";
      console.log(`Drawing runs at priority ${run.drawingPriority}${low}`);
    }
  }
  if (options.json) {
    fs.writeFileSync(
      options.json,
      `${JSON.stringify(
        runs.map(({ app, refresh, actions, launches, drawingPriority }) => ({
          app,
          refresh,
          drawingPriority,
          actions,
          launches,
        })),
        null,
        2
      )}\n`
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}
