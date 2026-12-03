<!--
   - This Source Code Form is subject to the terms of the Mozilla Public
   - License, v. 2.0. If a copy of the MPL was not distributed with this
   - file, You can obtain one at http://mozilla.org/MPL/2.0/.
   -->

# Contributing to Peppermint

Thanks for wanting to help. Please read our [Code of Conduct](../CODE_OF_CONDUCT.md) first.

Peppermint is a fork of [Zen](https://github.com/zen-browser/desktop), and Zen is merged in every day. The root `CONTRIBUTING.md` is Zen's own guide; this one is Peppermint's.

## Reporting something

- **A bug**: open an [issue](https://github.com/montanari-luca/Peppermint/issues/new?template=bug_report.yml).
- **An idea or feature request**: use the [feature request form](https://github.com/montanari-luca/Peppermint/issues/new?template=feature_request.yml).
- **A security problem**: report it privately through [GitHub Security Advisories](https://github.com/montanari-luca/Peppermint/security/advisories/new), never in a public issue.

If the bug is in a part Peppermint inherits from Zen and it also happens in Zen, please report it to Zen too.

## Local development setup

Run `./scripts/run-macos.sh` or `./scripts/run-windows.ps1` for a guided first build, or follow the manual steps in the [README](../README.md#-quick-start). Skipping them can lead to avoidable build errors.

After changing patches, prefs or `src/` build files, run `npm run import`. Then `npm run build:ui` for JavaScript, CSS and XHTML changes, or `npm run build` for C++, `moz.build` or new `.patch` files.

## Branches

```
mine (default, releases build from here)
  ├── feat/*                 short-lived feature branches, PR into mine
  └── sync/upstream-<date>   daily Zen merge, PR into mine (merge commit)
```

Branch from `mine` and open your pull request into `mine`. Sync pull requests are merged with a merge commit, never squashed or rebased.

## Where changes go

Zen's files must stay identical to upstream so the daily merge stays clean. A pre-commit hook and the pull request checks reject edits to them (except the paths in `peppermint/owned-paths.json`).

- **New feature or file**: `src/peppermint/<feature>/`, with its own `moz.build` (and `jar.inc.mn` for chrome files), registered in `src/peppermint/moz.build` and `src/peppermint/jar.inc.mn`. List user-facing features in `src/peppermint/features/PeppermintFeatures.sys.mjs`.
- **Start-up work**: `src/peppermint/common/PeppermintStartup.mjs`.
- **Tests**: `src/peppermint/tests/<suite>/`, listed in `src/peppermint/tests/moz.build`. Run them with `npm test -- <suite> --headless`.
- **New pref**: `prefs/peppermint/`. A changed default of a Zen or Firefox pref goes in `prefs/peppermint/overrides.yaml`.
- **Strings**: `peppermint/locales/en-US/`, mirroring the path under `locales/en-US/`. Never edit `locales/`. See [TRANSLATING.md](../peppermint/TRANSLATING.md).
- **Change to a Zen or Firefox file**: edit it under `engine/`, then save it as an overlay patch and re-import:

```bash
npm run pm:record -- <engine path> <feature>
npm run import
```

Keep internal `gZen*`, `zen.*` and `nsZen*` names as they are; only user-visible brand text changes.

## Pull requests

- Keep each pull request to one change, and describe what it does and why.
- Run `npm run lint` and the test suites your change touches.
- UI changes follow the existing design and color palette and work in every theme.

## Troubleshooting

If `npm run import` fails while applying `preferences-js.patch` or `preferences-xhtml.patch`, the `engine/` tree usually still has an old copy of those files from a previous import. `npm run import` resets them automatically; you can also run `git -C engine checkout HEAD -- browser/components/preferences/preferences.js browser/components/preferences/preferences.xhtml` and import again.
