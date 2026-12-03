<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding-art/peppermint-full.png">
    <img src="branding-art/peppermint-full.png" alt="Peppermint" width="200">
  </picture>
</p>

<div align="center">

# Peppermint

**A performant, productive Firefox-based browser. Built for focus, convenience & speed.**

_Peppermint is an independent fork of [Zen](https://github.com/zen-browser/desktop)._

[![License: MPL-2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](https://opensource.org/licenses/MPL-2.0)
[![Firefox Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fmontanari-luca%2FPeppermint%2Fmine%2Fsurfer.json&query=%24.version.candidate&label=Firefox&color=orange)](https://www.mozilla.org/firefox/)
[![Tests](https://github.com/montanari-luca/Peppermint/actions/workflows/peppermint-tests.yml/badge.svg?branch=mine)](https://github.com/montanari-luca/Peppermint/actions/workflows/peppermint-tests.yml)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](https://github.com/montanari-luca/Peppermint/releases)

[📥 Download Latest Release](https://github.com/montanari-luca/Peppermint/releases/latest) • [🐛 Report Bug](https://github.com/montanari-luca/Peppermint/issues/new?template=bug_report.yml) • [💡 Request Feature](https://github.com/montanari-luca/Peppermint/issues/new?template=feature_request.yml) • [📖 Documentation](https://peppermint.mintflow.dev/docs/)

</div>

---

## ✨ Why Peppermint?

Modern browsers focus too much on adding useless features that you'll maybe end up using once, instead of focusing on actual QoL features that will make your experience more enjoyable & hassle-free; No telemetry, sponsored shortcuts, and UI that fights for your attention. **Peppermint strips it all away and only focuses on making your experience smoother.**

|         🎯 **Focus First**          |     🛡️ **Privacy by Default**     |        ⚡ **Performance Tuned**         |
| :---------------------------------: | :-------------------------------: | :-------------------------------------: |
|       Zen-inspired minimal UI       |    No telemetry, no AI, no ads    |  Staged startup, only enabled features  |
| Vertical tabs, spaces & tab islands |   Isolated spaces & clean links   | Idle tabs unloaded, background work cut |
|   Command palette for power users   | Ad blocker set up on first launch |      LTO-optimized release builds       |

**Settings → Peppermint features** lists every Peppermint feature with its switch and shortcut, and a feature that is off does not even start.

---

## Features

### 🛡️ Privacy & security

- **Isolated spaces**: every new space gets its own container, so its cookies, sign-ins and site data never reach your other spaces. Existing spaces can be isolated from the space menu.
- **Browser import as spaces**: importing from Chrome, Edge, Brave, Vivaldi or Opera turns each profile into its own isolated space, with its bookmarks.
- **Ad blocker setup**: on first launch, pick uBlock Origin, AdGuard AdBlocker, Ghostery or AdBlock. Only the blocker Peppermint installed is ever swapped out.
- **Cookie banner blocker**: answers consent banners for you, refusing what it can, with per-site exceptions.
- **Clean links**: skips click trackers and AMP pages, and strips tracking parameters such as `utm_source` and `fbclid`.
- **Lookalike site warning**: warns you when a site you have never visited uses a name made to look like a popular one.
- **Site privacy & Forget This Site**: the site panel shows blocked trackers and stored data, and forgets a site in two clicks.
- **Unused permission removal**: camera, microphone, location and notification access is taken back from sites you have not visited in 90 days. Temporary permissions are supported too.
- **Vault**: passwords, two-factor codes and site permissions (with their history) behind one lock.
- **Ghost Mode**: hardened private windows that leave no history and can delete their downloads.
- **Fingerprinting protection** in normal windows, trimmed cross-site referrers and WebRTC that only exposes the default address.
- **No AI**: Firefox's chatbots, AI tab grouping, link previews, semantic history, Smart Window and the extension ML API are off. Translations still work, on your device and only when you ask.
- **No telemetry**, no studies, no sponsored content.

### 🗂️ Tabs & spaces

- Zen's vertical tabs, spaces, essentials, folders, split view and Glance.
- **Tab Islands**: a tab and the tabs opened from it are grouped, named after the first tab and renamable.
- **Tab Archive & snooze**: tabs you have not used for a while are archived, snoozed tabs come back at the time you pick, and both restore with their history. Sites can opt out.
- **Tab Unloader**: frees memory from idle background tabs, but keeps calls and screen shares loaded.
- **Undo Close**: a toast after tabs close reopens them in one click.
- **Close confirmation** for the tab close button (optional).
- **Tab numbers**: hold the tab shortcut modifier to see the number that selects each tab.
- **Split view from the keyboard**: move between panes and rotate them, and bind keys to more of Zen's commands.
- **Export & import**: Zen's Share items save a space, folder or split view to a `.peppermint` file, which you can import back from the space menu, the command palette or by dropping it on the sidebar. No server involved.
- **Library**: Zen's Library also shows the Tab Archive and your saved articles.
- **Live Folders** (from Zen): folders that refresh from RSS feeds or GitHub, paused while the browser is idle.

### 🔎 Address bar & command palette

- **Tab search** across every space, by title and address.
- **Popular site suggestions**: completes well known addresses as you type, without a network request.
- **Address bar tools**: decode JWTs, convert timestamps, preview colors, Base64, hashes, UUIDs and JSON right in the address bar.
- **URL Snippets**: short keywords that open a search or page, such as `yt` for YouTube.
- **Command palette** additions: window, site and settings commands, plus a toggle for every Peppermint feature.

### 🧰 Tools

- **Notepad**: encrypted Markdown notes, on their own or about the page you are on, all listed in `about:notes`. Can sync through Firefox Sync (off by default).
- **Reader & saved articles**: clutter-free reading, articles saved for offline reading with tags and read state, and a "send to Notepad" action.
- **Screenshot editor**: arrows, boxes, text and redaction before you save.
- **Keyboard shortcut sheet** (`Cmd/Ctrl + /`): every shortcut in one searchable sheet, and the place to change them.
- **Peppermint Report** (`about:report`): what Peppermint blocked, unloaded and archived for you this week, month or year.
- **Homepage**: a new tab page with your top sites, a clock and your report.
- **Rebase Sync & Push Sync**: force this device to match Firefox Sync, or force Sync to match this device. Peppermint's settings sync too.

### ⚙️ System & performance

- **Underpowered Mode**: on low battery or high CPU and memory use, freezes background tabs and turns off blur and motion effects. Media, calls and Glance are left alone.
- **Startup Doctor**: times each launch and shows in `about:report` what slows startup down, with a fix for each cause.
- **Janitor** (opt-in): clears stale temporary files, caches and traces on launch, daily or weekly, with a run history.
- **Staged startup**: Peppermint features start in phases around the first paint, and background wakeups and disk writes are skipped when nothing changed.
- **Signed updates**: Peppermint's own updater installs an update only when its signed update information and its checksum both match.
- **Every language Zen ships**: Peppermint's own strings are translated on Crowdin and fall back to English until they are.

### What Peppermint changes in Zen

- Settings stay in `about:preferences`, reorganized, with more options and the **Peppermint features** pane (a switch, the shortcut and search keywords for every feature, and a "New" badge after an update).
- Panels with consistent colors and design, a polished frosted glass look, and Peppermint's default themes and settings.
- Sharing saves to a file instead of a share server.
- Underpowered Mode also covers Zen's blur and motion effects.
- Many small QoL fixes; Zen's own improvements still arrive every day.

---

### Known issues

- No QR code passkey sign-in on macOS

[Temporary Fixes](KITF.md)

---

### Verify your download

Each release lists the SHA-256 of every file (in `SHA256SUMS.txt` and the release notes), and GitHub records how each file was built. To check a file:

```bash
gh attestation verify Peppermint-<version>-macos-universal.dmg --repo montanari-luca/Peppermint
```

Installed copies do this for you: an update installs only when its signed update information and its checksum both match.

---

### TODOs

- [x] Isolated spaces (a container per space for cookies, sign-ins and site data)
- [ ] Fully isolated spaces (history, passwords and extensions are still shared between spaces)
- [ ] First Linux release (CI already builds it)

---

## If you're not interested in the source-code or contributing, you can stop here.

---

## 🚀 Quick Start

### Prerequisites

- **Node.js** 22 (see `.nvmrc`)
- **Python** 3.11 (see `.python-version`)
- **Rust** 1.95 (see `rust-toolchain.toml`; used by the `ffprefs` tool)
- **Git**
- Platform build tools:
  - **Windows**: Visual Studio 2022 + Windows 10 SDK
  - **macOS**: Xcode Command Line Tools and GNU tar (`brew install gnu-tar`)
  - **Linux**: `build-essential`, `pkg-config`, `gtk3-devel`, `libasound2-dev`

### One-Command Setup

```bash
git clone https://github.com/montanari-luca/Peppermint.git peppermint
cd peppermint

# macOS: installs missing tools, downloads Firefox, builds once and launches
./scripts/run-macos.sh

# Windows
powershell -ExecutionPolicy Bypass -File .\scripts\run-windows.ps1
```

Pass `--rebuild` (macOS) or `-Rebuild` (Windows) to force a new build.

### Manual Build

```bash
# Install dependencies
npm ci

# Download the Firefox source, apply Zen and Peppermint patches, bootstrap
npm run init

# Full build (needed for C++, moz.build or new .patch changes)
npm run build

# UI-only rebuild (JS, CSS, XHTML), after a full build
npm run build:ui

# Run from source
npm start
```

`npm run build` caps parallel jobs to the machine (one per 4 GB of RAM, two cores free). Override with `PM_BUILD_JOBS=<n>`.

### Tests and checks

```bash
npm test -- <suite> --headless   # peppermint/tests/<suite>, then zen/tests/<suite>
npm run lint                     # lint zen and peppermint
npm run typecheck                # TypeScript check of src/zen
```

### Releases and CI

GitHub Actions builds, tests and publishes releases for Windows, macOS (universal) and Linux; see [peppermint/RELEASING.md](peppermint/RELEASING.md). The browser tests run nightly, and Zen is merged in daily through a pull request (`sync-zen-firefox.yml`).

To translate Peppermint, see [peppermint/TRANSLATING.md](peppermint/TRANSLATING.md).

---

### Key Technologies

| Layer            | Technology                                                          |
| ---------------- | ------------------------------------------------------------------- |
| **Engine**       | Firefox (Gecko), version in `surfer.json`                           |
| **Base**         | [Zen Browser](https://github.com/zen-browser/desktop), merged daily |
| **UI**           | Browser chrome in JavaScript modules, XHTML and CSS                 |
| **Build System** | [Surfer](https://github.com/zen-browser/surfer)                     |
| **Patching**     | Zen patches + Peppermint overlay patches (`peppermint/patches/`)    |
| **Preferences**  | YAML in `prefs/`, compiled by `ffprefs` (Rust)                      |

### Privacy defaults

Peppermint's defaults live in `prefs/peppermint/` (one file per feature, `no-ai.yaml` for the AI switches, `overrides.yaml` for changed Zen and Firefox defaults). A few of them:

```yaml
# Strip tracking parameters from links
privacy.query_stripping.enabled: true

# Fingerprinting protection in normal windows
privacy.fingerprintingProtection: true

# Trim cross-site referrers to the origin
network.http.referer.XOriginTrimmingPolicy: 2

# WebRTC only exposes the default address
media.peerconnection.ice.default_address_only: true
```

Telemetry, health reports and studies are off through the privacy prefs Peppermint inherits from Zen (`prefs/privatefox/`), and a test fails if a Firefox update adds an AI feature that is on.

---

## 🤝 Contributing

We welcome contributions! Please read our [Contributing Guide](.github/CONTRIBUTING.md) and [Code of Conduct](CODE_OF_CONDUCT.md) first.

### Development Workflow

```bash
# 1. Fork & clone
git clone https://github.com/<your-user>/Peppermint.git
cd Peppermint

# 2. Create a feature branch from mine
git checkout -b feat/amazing-feature mine

# 3. Make changes, apply them and test locally
npm run import && npm run build:ui && npm start
npm test -- <suite> --headless

# 4. Lint & format
npm run lint:fix

# 5. Open a PR into `mine`
```

### Branch Strategy

```
mine (default, releases build from here)
  ├── feat/*                 short-lived feature branches, PR into mine
  └── sync/upstream-<date>   daily Zen merge, PR into mine (merge commit)
```

### Where changes go

Zen's files stay identical to upstream so the daily merge stays clean. Peppermint's own code lives in its own layer:

- **New feature**: `src/peppermint/<feature>/`, registered in `src/peppermint/moz.build` and `src/peppermint/jar.inc.mn`, and listed in the features pane (`src/peppermint/features/PeppermintFeatures.sys.mjs`).
- **New pref**: `prefs/peppermint/`. Changed default of a Zen or Firefox pref: `prefs/peppermint/overrides.yaml`.
- **Strings**: `peppermint/locales/en-US/`.
- **Change to a Zen or Firefox file**: edit it under `engine/`, then save it as an overlay patch:

```bash
npm run pm:record -- <engine path> <feature>
npm run import
```

---

## 📦 Distribution

### Official Builds

- **macOS**: `.dmg` (universal)
- **Windows**: installer and portable `.zip` (x64; ARM64 when built)
- **Linux**: `.tar.xz` (x86_64), from the first release CI publishes

### Updates

Peppermint has its own updater instead of Mozilla's MAR updates: it reads a small JSON file (`peppermint.update.url`), checks its Ed25519 signature and the installer's checksum, downloads the installer for your platform in the background and swaps the app on restart. A build without a release key, such as a fork, only links to the download. See [peppermint/RELEASING.md](peppermint/RELEASING.md) to sign your own.

---

## 🛡️ Security

- **Report Vulnerabilities**: privately through [GitHub Security Advisories](https://github.com/montanari-luca/Peppermint/security/advisories/new)
- **Dependencies**: weekly `npm audit` in CI

---

## 📄 License

**Mozilla Public License 2.0**; see [LICENSE](LICENSE) or [MPL-2.0](https://www.mozilla.org/MPL/2.0/).

> This project incorporates code from:
>
> - [Mozilla Firefox](https://github.com/mozilla/gecko-dev) (MPL-2.0)
> - [Zen Browser](https://github.com/zen-browser/desktop) (MPL-2.0)
> - [LibreWolf](https://gitlab.com/librewolf-community/browser) (MPL-2.0)
> - [arkenfox user.js](https://github.com/arkenfox/user.js) (Unlicense)

---

## 🙏 Acknowledgments

<div align="center">

| Project                                         | Contribution                               |
| ----------------------------------------------- | ------------------------------------------ |
| [Mozilla](https://mozilla.org/)                 | Firefox engine & platform                  |
| [Zen Browser](https://zen-browser.app/)         | Upstream fork base & Surfer build system   |
| [LibreWolf](https://librewolf.net/)             | Privacy patches & hardened prefs reference |
| [arkenfox](https://github.com/arkenfox/user.js) | Privacy preference templates               |
| [uBlock Origin](https://ublockorigin.com/)      | Content blocker offered at first launch    |

</div>

---
