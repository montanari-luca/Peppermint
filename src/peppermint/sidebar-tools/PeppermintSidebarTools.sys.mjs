/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The sidebar's bottom bar has two rows. Zen's foot bar
 * (zen-sidebar-foot-buttons) holds Spaces and the Library; the tools row
 * below it holds Ghost Mode, Underpowered Mode and Mint Note.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  MintPages: "moz-src:///peppermint/mint/MintPages.sys.mjs",
});

export const TOOLS_AREA = "peppermint-sidebar-tools";
export const FOOT_AREA = "zen-sidebar-foot-buttons";

// Set once a profile had the button in the foot bar, so its absence means it
// was removed (CustomizableUI only records unseen add-on widgets).
const MOVED_FROM_FOOT = {
  "zen-ghost-mode-button": "zen.ghost-mode.migrated-button",
  "zen-underpowered-button": "zen.underpowered.migrated-button",
};
const NOTE_BUTTON = "peppermint-mint-note-button";
const NOTE_ICON = "chrome://browser/skin/zen-icons/note.svg";

export const MintNoteWidget = {
  id: NOTE_BUTTON,
  l10nId: NOTE_BUTTON,
  overflows: false,

  onCreated(node) {
    node.classList.add("zen-sidebar-action-button");
    node.setAttribute("image", NOTE_ICON);
  },

  onCommand(event) {
    lazy.MintPages.open(event.view, "note");
  },
};

/**
 * @returns {object|null} The toolbar layout CustomizableUI saved
 */
function savedState() {
  try {
    return JSON.parse(
      Services.prefs.getStringPref("browser.uiCustomization.state", "")
    );
  } catch {
    return null;
  }
}

/**
 * The tools row's default buttons. On a profile that saved its toolbars
 * before the row existed, the row only takes the buttons that are in the foot
 * bar, or that the profile never had, so a button moved elsewhere or removed
 * stays where it is. Needs the foot bar restored first.
 *
 * @param {object} CustomizableUI
 * @returns {string[]}
 */
export function toolsAreaDefaults(CustomizableUI) {
  const all = [...Object.keys(MOVED_FROM_FOOT), NOTE_BUTTON];
  const state = savedState();
  const placements = state?.placements;
  if (!placements || TOOLS_AREA in placements) {
    return all;
  }
  const seen = new Set(state.seen ?? []);
  const savedArea = id =>
    Object.keys(placements).find(area => placements[area]?.includes(id));
  const known = id =>
    seen.has(id) ||
    (id in MOVED_FROM_FOOT &&
      Services.prefs.getBoolPref(MOVED_FROM_FOOT[id], false));
  return all.filter(id => {
    const area = CustomizableUI.getPlacementOfWidget(id)?.area ?? savedArea(id);
    return area ? area == FOOT_AREA : !known(id);
  });
}

/**
 * Registers the tools row of a window, after Zen's foot bar: the first time,
 * the row takes its buttons from the restored foot bar.
 *
 * @param {Window} window
 */
export function registerToolsRow(window) {
  const { CustomizableUI } = window;
  if (!CustomizableUI.areas.includes(TOOLS_AREA)) {
    CustomizableUI.registerArea(TOOLS_AREA, {
      type: CustomizableUI.TYPE_TOOLBAR,
      defaultPlacements: toolsAreaDefaults(CustomizableUI),
      defaultCollapsed: null,
    });
  }
  CustomizableUI.registerToolbarNode(
    window.document.getElementById(TOOLS_AREA)
  );
}

export const PeppermintSidebarTools = { MintNoteWidget, registerToolsRow };
