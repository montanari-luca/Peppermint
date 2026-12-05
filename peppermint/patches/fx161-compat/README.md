# Firefox 161 compatibility

Zen's `dev` branch targets Firefox 162 (`surfer.json` `candidate`), while
Peppermint builds the release brand on Firefox 161 (`version`). Everything
here, and in `src/peppermint/fx161-compat/`, exists only to run Zen's 162 code
on 161. Delete both folders when the engine moves to Firefox 162: overlays
here are skipped from then on, and `peppermint/scripts/tests/compat.test.mjs`
fails until the folders are gone.

## What is here

- `acks.json`: hunks of Zen's 162 patches that cannot apply to 161, and what
  `npm run import` does instead (`skip` the 162 hunk, `keep-old` the hunk from
  the previous, 161 version of the patch, or allow `fuzz`). Each entry says
  why.
- `zen__migration__ZenProfileMigrators.sys.mjs.patch`: Zen dropped the Arc
  migrator's `getResources`, `getLastUsedDate` and `_getSidebarPath` because
  Firefox 162's own Arc migrator has them; on 161 they are still needed.

## In `src/peppermint/fx161-compat/`

- Byte copies of Zen patches that Zen deleted because Firefox 162 ships the
  change (Surfer applies every `.patch` under `src/`):
  - `external-patches/firefox/get_exposable_uri.patch`:
    `BrowserUtils.getExposableURI`, used by `ZenCommonUtils.mjs`.
  - `external-patches/firefox/arc_browser_migrator.patch`: the Arc migrator
    (with `ArcProfileMigrator` pointing at Zen's module, which is why the
    `MigrationUtils` hunk that repoints it is skipped in `acks.json`).
  - `browser/components/aiwindow/ui/modules/AIWindow-sys-mjs.patch`: the early
    return in `_updateHamburgerMenuPosition`.
  - `browser/components/preferences/sync-inc-xhtml.patch`: the Spaces row of
    the Sync pane. Peppermint's `sync` overlay adds its Notes row next to it;
    Firefox 162 rebuilds that pane, so the Notes row has to be ported there.
- `drag-and-drop.mjs` (registered in `jar.inc.mn`): Firefox 162's module path
  for `TabDragAndDrop`, which Zen's `ZenDragAndDrop.js` imports; on 161 it
  re-exports the window global from `drag-and-drop.js`.
