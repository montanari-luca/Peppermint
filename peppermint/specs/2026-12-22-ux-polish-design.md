# UX polish: motion, page loads, convenience, Peppermint's pages

Date: 2026-12-22. Status: design approved in chat, spec waiting for review.

## Goal

Peppermint feels faster and more fluid in everyday use, on every theme.

Limits:

- No new idle cost: nothing runs, polls or connects while nobody uses the browser.
- Reduced Motion and Underpowered Mode are respected everywhere. Underpowered Mode sets `ui.prefersReducedMotion`, so `gReduceMotion` in chrome code and `prefers-reduced-motion` in CSS cover both.
- Zen's files stay identical to upstream. Changes to them are small overlay patches (`npm run pm:record`).

Out of scope: tab previews on hover (left for later), retiming Zen's own animations, new colors.

## Baseline

Local build of 2026-12-22, headless, 1280x810.

| What | Today | Target |
| --- | --- | --- |
| New tab row fully visible | 130 to 200 ms | under 160 ms |
| Same, main thread busy | 250 to 316 ms | under 160 ms |
| New tab row starts to show | 33 to 101 ms, 154 to 217 ms busy | within about two frames |
| Page widths laid out per sidebar toggle | 8 to 9 | 2 (before and after) |

## Part 1: Everyday motion

**Shared timings.** `src/peppermint/common/peppermint-motion.css` defines custom properties on `:root`: fast 120 ms (feedback, tab rows), base 180 ms (things that enter, leave or move), slow 260 ms (large surfaces), one ease-out curve for entering and one ease-in for leaving. `PeppermintStartup` loads it in the paint phase and Peppermint's pages link it. Overlay code that animates from JavaScript uses the same numbers.

**New tab row** (`ZenVerticalTabsManager.mjs`, existing overlay). `animateItemOpen` waits for `requestIdleCallback` with a 150 ms timeout. It waits for `requestAnimationFrame` instead. One frame is still needed, because glance and split view claim a tab only after it is created.

**Sidebar toggle** (`ZenCompactMode.mjs`, new overlay). Today the sidebar's margin is animated, so the page is laid out again on each frame. Instead, the sidebar and everything beside it (`#zen-appcontent-wrapper`) slide together with `transform`, and the page keeps its wide layout during the slide:

- Hiding: the final layout applies first, both start at their old place and slide to the new one.
- Showing: both slide first, then the final layout applies once.

This differs from the chat design, which had the sidebar slide over the page. Outside compact mode the sidebar has no background of its own, so page text would show through it. The right-side sidebar is mirrored. A toggle during a slide, a closed window or Reduced Motion always ends in the final layout with no leftover inline styles.

**Toasts** (`ZenToasts.mjs`, existing overlay). A toast fades in and slides 8 px from the top instead of growing from nothing, and leaves the same way. `reduceMotion: false` is removed; with Reduced Motion toasts appear and leave at once. `PeppermintUndoClose` takes its toast down through `gZenUIManager.hideToast` instead of removing the element.

## Part 2: Faster page loads

`prefs/peppermint/additions.yaml`: `network.http.speculative-parallel-limit` goes from 0 to 6. At 0, Firefox drops every early connection. Firefox's own triggers then work again:

- pressing the mouse on a link;
- typing in the address bar (the search engine, or the autofilled site) and pressing a result, never in private windows;
- hovering an unloaded tab;
- `rel=preconnect` hints of a page that is loading.

`network.prefetch-next`, `network.dns.disablePrefetch` and `browser.places.speculativeConnect.enabled` keep their values. The comment in the file explains the split. Known cost: a site can see a connection for a click that is never finished.

## Part 3: Convenience

**Last tab shortcut.** New `src/peppermint/last-tab/PeppermintLastTab.sys.mjs` with the command `cmd_peppermintLastTab`, default key Ctrl+` on every platform, listed under Tabs in the shortcut settings through `PEPPERMINT_KEY_CATEGORIES`. It selects the open tab with the newest `lastAccessed` in the window, so pressing it twice returns to the start. It skips the selected tab, panes of the current split view, glance tabs, closing tabs and the empty homepage tab. A tab in another space switches to that space, and a locked space asks to unlock as usual. With no candidate it does nothing. It gets an entry in `PeppermintFeatures` with a new `GENERATION`, so the feature tour announces it once.

**Homepage cards.** Two more cards become links, with the hover, focus and keyboard behavior of the report card:

- "Most used website" opens the page it names in a new tab. `queryTopSite` also returns the URL. Without data, or in a private window, the card is not a link.
- "Downloads" opens the Library on Downloads, or Firefox's downloads view when the Library is off.

**Middle-click New Tab.** `browser.tabs.searchclipboardfor.middleclick` is on for every platform (Firefox turns it on for Linux only). Cmd/Ctrl+click on New Tab already pastes and searches; this adds the mouse-only way.

## Part 4: Peppermint's pages

**One stylesheet.** `src/peppermint/common/mint-page.css` holds what notes, saved articles, archive and report repeat today: the colors (three of the four copies are identical, report lacks one), page layout, buttons, search field, list rows and empty states. Colors do not change. Each page keeps only its own rules. The vault keeps its stylesheet, since its colors differ on purpose, and takes the shared timings.

**Motion.**

- The page's main container fades in once per load. Rows do not animate on render, because the lists are rebuilt on each search keystroke.
- Buttons, chips and rows get hover and press feedback (color and a slight scale).
- Deleting a note, saved article or archived tab fades and collapses its row before the list is rebuilt, through one shared helper, `src/peppermint/common/mint-page.mjs`. If the animation is cut short, the deletion still happens.

**Homepage.** Fades in over about 160 ms with a slight rise when it opens. It never takes focus and never delays the address bar.

## Tests

New or extended suites in `src/peppermint/tests/`:

- `motion` (new): a tab row starts within a few frames while the main thread is busy; a sidebar toggle gives the page two widths and leaves no inline styles, on both sides and when toggled twice quickly; toasts and rows do not move with Reduced Motion.
- `last_tab` (new): toggles between two tabs, across spaces, skips split panes and closed tabs, does nothing with one tab.
- `homepage`: the two cards open their targets by mouse and keyboard; no link without data.
- `privacy_defaults`: the early connection limit is 6; prefetch and DNS prefetch stay off.
- `notepad`, `reader`, `tab_archive`, `report`: existing tests pass; deleting a row still works with and without motion.

Also run: Zen's `compact_mode`, `tabs`, `spaces`, `ui` and `performance`, Peppermint's `undo_close`, `split_keys`, `feature_tour`, `features`, `startup`, `shortcut_sheet`, `vault` and `underpowered`, the node tests, `l10n-check` and lint. The baseline measurements are repeated on the new build, and the changes are checked by eye in light and dark.

## Delivery

One commit per part on `mine`, in the order above, pushed when all four pass. Each part works without the others, except that parts 1 and 4 share the timings file. A UI rebuild is enough.
